<script setup lang="ts">
import { ref, reactive, computed, onMounted, onUnmounted, watch, nextTick, useId } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { RotateCcw, SendHorizontal, TriangleAlert, RefreshCw } from 'lucide-vue-next';
import BottomSheet from './BottomSheet.vue';
import chatGPTService from '../services/chatgpt';
import { apiFetch } from '../services/api';
import { renderChatMarkdown } from '../utils/chatMarkdown';
import { calentarChat } from '../utils/chatWarmup';
import { trimHistory, quickRepliesMessageId, sanitizeQuickReplies, anuncioRespuesta, ANUNCIO_ESCRIBIENDO } from '../utils/chatHelpers';
import { loadPending, savePending, clearPending, createPollGuard, chatErrorMessage } from '../services/chatPending';
import { haptico } from '../native/haptico';
import { esNativo } from '../native';
import { notificaciones, decidirAvisoCoach, textoAviso } from '../native/notificaciones';
import { usePlan } from '../composables/usePlan';
import TarjetaPropuesta from './plan/TarjetaPropuesta.vue';
import { desplazamientoLocalMin } from '../utils/constancia';
import { fechaConDia } from '../utils/bloque';
import {
  construirPayloadChat, componerEstadoHoy, sugerenciasPlan, sugerenciasEntreno, propuestaDeEsteJob, mensajeLocalResolucion, hayBloqueActivo,
  ESTADO_HOY_DEFECTO, OPCIONES_ENERGIA, OPCIONES_TIEMPO, type EstadoHoy,
} from '../utils/chatPlan';

// Props
interface Props {
  /** 'entrevista': conversación guiada para conocer al usuario (sin entreno asociado) · 'plan': planificar bloques (sin entreno abierto) */
  modo?: 'entreno' | 'entrevista' | 'plan';
  /** Solo modo plan: si hay bloque activo (ajusta las sugerencias); undefined = aún no se sabe */
  hayBloque?: boolean;
  entrenoId?: number;
  entrenoData?: any;
  series?: any[];
  ejercicios?: any[];
}

const props = withDefaults(defineProps<Props>(), {
  modo: 'entreno',
  hayBloque: undefined,
  entrenoId: undefined,
  entrenoData: undefined,
  series: () => [],
  ejercicios: () => []
});

const esEntrevista = computed(() => props.modo === 'entrevista');
const esPlan = computed(() => props.modo === 'plan');
// Clave del historial y del job en curso: uno por entreno y uno aparte para la entrevista y para el plan
const scope = computed(() => (esEntrevista.value ? 'entrevista' : esPlan.value ? 'plan' : props.entrenoId));

// Plan por bloques: estado compartido con la pantalla Plan y la portada
const plan = usePlan();
const bloqueActivo = computed(() => !esPlan.value && !esEntrevista.value && hayBloqueActivo(plan.bloque.value));

// Definir emits
const emit = defineEmits(['refresh']);

// Estados reactivos
const route = useRoute();
const router = useRouter();
// El chat vive en una hoja inferior que se abre con ?chat=1 (lo pone la pantalla del entreno o la navegación)
const isOpen = computed(() => route.query.chat === '1');
const closeChat = () => {
  const { chat: _chat, ...rest } = route.query;
  void router.replace({ query: rest });
};
const openChat = () => {
  void router.replace({ query: { ...route.query, chat: '1' } });
};
const messages = ref<Array<{id: number, text: string, isUser: boolean, timestamp: Date, quickReplies?: string[], isError?: boolean}>>([]);
const newMessage = ref('');
const isLoading = ref(false);
const isFirstMessage = ref(true);
const messagesContainer = ref<HTMLElement | null>(null);
const inputRef = ref<HTMLTextAreaElement | null>(null);
const mounted = ref(true);

// Aviso para lectores de pantalla: la burbuja se reescribe cada 600 ms, así que solo se anuncia
// el inicio ("escribiendo") y el final de la respuesta, nunca el texto parcial.
const anuncio = ref('');
watch(isLoading, (cargando, antes) => {
  if (cargando && !antes) {
    anuncio.value = ANUNCIO_ESCRIBIENDO;
    return;
  }
  if (!cargando && antes) {
    const ultimo = messages.value[messages.value.length - 1];
    anuncio.value = ultimo && !ultimo.isUser ? anuncioRespuesta(ultimo.text, ultimo.isError) : '';
  }
});


// Mensaje de bienvenida
const welcomeMessage = computed(() => {
  if (esPlan.value) return 'Aquí planificamos tus bloques: crear uno, ajustar semanas o cambiar ejercicios principales.';
  if (esEntrevista.value) return 'Te hago unas preguntas cortas. Si ya tengo cosas apuntadas de ti, primero las repasamos una a una para confirmarlas, corregirlas o borrarlas; luego completo lo que falte: objetivos, experiencia, días, material, lesiones y preferencias.';
  return 'Conozco tu historial, tus récords y qué músculos llevan más tiempo sin trabajar. Pídeme el entreno de hoy o elige una sugerencia.';
});

const QUICK_PROMPTS_ENTREVISTA = ['Empezar la entrevista'];
const QUICK_PROMPTS_ENTRENO = [
  'Propón el entreno de hoy',
  'Dame 2 opciones distintas',
  '¿Qué músculo me toca?',
  '¿En qué ejercicio estoy estancado?',
  'Hoy estoy cansado, algo ligero',
];
const QUICK_PROMPTS = computed(() => {
  if (esEntrevista.value) return QUICK_PROMPTS_ENTREVISTA;
  if (esPlan.value) return sugerenciasPlan(props.hayBloque);
  // Con bloque activo, «el entreno de hoy» se pide con el selector de estado (un toque), no con un chip, y se ofrece el seguimiento
  return sugerenciasEntreno(QUICK_PROMPTS_ENTRENO, bloqueActivo.value);
});

// Selector «¿cómo vienes hoy?»: compone el mensaje en el cliente (sin gastar una pregunta del modelo)
const estadoHoy = reactive<EstadoHoy>({ ...ESTADO_HOY_DEFECTO });
const idEstadoHoy = `estado-hoy-${useId()}`;
const mostrarSelectorHoy = computed(() => bloqueActivo.value && !isLoading.value && (route.query.prompt === 'hoy' || !messages.value.some(m => m.isUser)));
const enviarEstadoHoy = () => { void sendText(componerEstadoHoy(estadoHoy)); };

// Las sugerencias solo se muestran mientras no haya conversación
const showQuickPrompts = computed(() => !isLoading.value && !messages.value.some(m => m.isUser));

const sendQuickPrompt = (text: string) => {
  newMessage.value = text;
  sendMessage();
};

const autoResize = () => {
  const el = inputRef.value;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 120) + 'px';
};

// Al abrir: bienvenida si no hay conversación y scroll al final (sin foco en el campo: no se abre el teclado)
const onOpened = () => {
  // Precalienta la conexión (GET ligero, sin LLM) solo la primera vez desde la última sesión; nunca bloquea la apertura
  calentarChat(apiFetch, typeof localStorage !== 'undefined' ? localStorage : null);
  // El plan se lee al abrir (barato): con bloque activo aparece el selector del día
  if (!esEntrevista.value) void plan.cargar();
  if (messages.value.length === 0) {
    messages.value.push({ id: Date.now(), text: welcomeMessage.value, isUser: false, timestamp: new Date() });
  }
  nextTick(() => {
    scrollToBottom();
  });
};

watch(isOpen, (open) => {
  if (open) onOpened();
  keyboardInset(open);
});

// Mantiene el compositor sobre el teclado móvil: reduce la hoja según el viewport visual
let vv: VisualViewport | null = null;
const updateKeyboard = () => {
  if (!vv) return;
  const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
  document.documentElement.style.setProperty('--chat-kb', `${Math.round(inset)}px`);
  nextTick(scrollToBottom);
};
const keyboardInset = (open: boolean) => {
  if (typeof window === 'undefined' || !window.visualViewport) return;
  if (open && !vv) {
    vv = window.visualViewport;
    vv.addEventListener('resize', updateKeyboard);
    vv.addEventListener('scroll', updateKeyboard);
    updateKeyboard();
  } else if (!open && vv) {
    vv.removeEventListener('resize', updateKeyboard);
    vv.removeEventListener('scroll', updateKeyboard);
    vv = null;
    document.documentElement.style.removeProperty('--chat-kb');
  }
};

// Consulta frecuente para que el texto aparezca casi en tiempo real (lecturas D1 baratas)
const POLL_INTERVAL_MS = 600;
// Con la app oculta (solo APK) se sigue sondeando más despacio para poder avisar con una notificación local
const POLL_OCULTA_MS = 3000;
// Tope del sondeo oculto: pasado, se espera a volver a la app como en la web (si el servidor se cuelga, no se sondea para siempre)
const TOPE_OCULTA_MS = 3 * 60_000;
const MAX_POLL_FAILURES = 5;

type ChatStatus = {
  status: string; fullText: string;
  workoutUpdated: boolean; error?: string;
  phase?: string | null;
  quickReplies?: string[] | null;
};

// Fase visible (Pensando…, Añadiendo 3 series…); vacía cuando no hay respuesta en curso
const phase = ref('');
// Mientras se escribe el texto ya es la señal de progreso: la línea de estado solo sirve para pensar y herramientas
const statusLine = computed(() => (isLoading.value && phase.value && phase.value !== 'Escribiendo…') ? phase.value : '');
// Mensaje bajo el que se muestran las respuestas rápidas (solo el último del bot)
const chipsMessageId = computed(() => quickRepliesMessageId(messages.value, isLoading.value));
// El texto de la última burbuja del bot todavía está vacío (indicador de escritura en lugar de línea de estado)
const awaitingFirstText = computed(() => isLoading.value && (!messages.value.length || messages.value[messages.value.length - 1]?.text === ''));

// Un solo bucle de polling a la vez (enviar y retomar nunca lo duplican)
const pollGuard = createPollGuard();
// Despierta al bucle pausado mientras la página está oculta
let wakeWaiters: Array<() => void> = [];
const waitUntilVisible = () => new Promise<void>(resolve => {
  if (!document.hidden) return resolve();
  wakeWaiters.push(resolve);
});
const wakePoller = () => {
  const waiters = wakeWaiters;
  wakeWaiters = [];
  waiters.forEach(w => w());
};

// Último mensaje del bot que recibe el texto de la respuesta; lo recrea si se perdió el marcador
const ensureBotMessage = (botMessageId: number) => {
  let botMsg = messages.value.find(m => m.id === botMessageId);
  if (!botMsg) {
    messages.value.push({ id: botMessageId, text: '', isUser: false, timestamp: new Date() });
    botMsg = messages.value.find(m => m.id === botMessageId)!;
  }
  return botMsg;
};

/**
 * Sondea el job hasta que termine (done/error). Mientras la página está oculta se pausa (el servidor
 * sigue trabajando en la cola) y se reanuda al volver. Lanza Error con el texto para el usuario si falla.
 */
const pollJob = async (jobId: string, botMessageId: number): Promise<void> => {
  const token = pollGuard.start();
  if (token === null) return; // ya hay otro bucle sondeando
  let pollFailures = 0;
  let ocultoDesde: number | null = null;
  try {
    while (mounted.value && pollGuard.isCurrent(token)) {
      // Web: se pausa con la pestaña oculta. APK: se sigue a ritmo lento (mientras el sistema deje correr el WebView)
      if (!document.hidden) ocultoDesde = null;
      else if (ocultoDesde === null) ocultoDesde = Date.now();
      if (document.hidden && (!esNativo || Date.now() - (ocultoDesde ?? Date.now()) > TOPE_OCULTA_MS)) {
        await waitUntilVisible();
        continue;
      }
      await new Promise(resolve => setTimeout(resolve, document.hidden ? POLL_OCULTA_MS : POLL_INTERVAL_MS));
      if (!mounted.value || !pollGuard.isCurrent(token)) break;
      if (document.hidden && !esNativo) continue;

      let status: ChatStatus;
      try {
        status = await apiFetch<ChatStatus>('/api/chatStatus', { jobId });
        pollFailures = 0;
      } catch (pollError: any) {
        // Errores de red puntuales se reintentan; un job perdido o fallos repetidos no
        if (pollError.message?.includes('Job no encontrado') || ++pollFailures >= MAX_POLL_FAILURES) {
          clearPending(scope.value);
          // Puede que el plan ya se haya aplicado: refrescar para mostrar lo guardado
          emit('refresh');
          throw new Error('Se perdió la conexión con el entrenador. Inténtalo de nuevo.');
        }
        console.warn('Poll retry:', pollError);
        continue;
      }
      if (!mounted.value || !pollGuard.isCurrent(token)) break;

      phase.value = status.phase || '';
      // El backend devuelve el texto acumulado hasta el momento
      if (status.fullText) {
        const botMsg = ensureBotMessage(botMessageId);
        if (botMsg.text !== status.fullText) {
          botMsg.text = status.fullText;
          nextTick(() => scrollToBottom());
        }
      }

      if (status.status === 'done') {
        const botMsg = ensureBotMessage(botMessageId);
        botMsg.text = status.fullText;
        botMsg.quickReplies = sanitizeQuickReplies(status.quickReplies);
        clearPending(scope.value);
        // Siempre se refresca: es barato y evita páginas desfasadas
        emit('refresh');
        avisarRespuesta(status.fullText);
        // Si el entrenador cambió algo, puede haber una propuesta del plan: se pinta como tarjeta bajo este mensaje
        if (status.workoutUpdated && !esEntrevista.value) void revisarPropuesta(jobId, botMessageId);
        break;
      }
      if (status.status === 'error') {
        console.error('Error del entrenador:', status.error);
        clearPending(scope.value);
        // Un plan parcial pudo aplicarse antes del fallo
        emit('refresh');
        throw new Error(chatErrorMessage(status.error));
      }
    }
  } finally {
    pollGuard.stop(token);
    phase.value = '';
  }
};

// ---- Propuestas del plan (tarjeta bajo el mensaje del job que las creó) ----
const propuestaMsgId = ref<number | null>(null);
const errorPropuesta = ref('');
const revisarPropuesta = async (jobId: string, botMessageId: number) => {
  await plan.cargar(true);
  if (!mounted.value) return;
  errorPropuesta.value = '';
  propuestaMsgId.value = propuestaDeEsteJob(plan.propuesta.value, jobId) ? botMessageId : null;
};
const mensajeLocal = (texto: string) => {
  messages.value.push({ id: Date.now(), text: texto, isUser: false, timestamp: new Date() });
  anuncio.value = texto;
};
const resolverPropuesta = async (aceptar: boolean) => {
  const p = plan.propuesta.value;
  if (!p) return;
  errorPropuesta.value = '';
  const r = aceptar ? await plan.confirmar(p) : await plan.descartar(p);
  if (!r.ok) { errorPropuesta.value = r.mensaje; return; }
  propuestaMsgId.value = null;
  // El mensaje entra en el historial local: el modelo lo verá en el siguiente turno
  const inicio = plan.bloque.value?.fechaInicio ? fechaConDia(plan.bloque.value.fechaInicio) : '';
  mensajeLocal(mensajeLocalResolucion(p.tipo, aceptar ? 'aplicada' : 'descartada', inicio));
  emit('refresh');
};

// Respuesta lista: con la app a la vista, un toque háptico suave; oculta (APK), notificación local que abre este chat
const avisarRespuesta = (texto: string) => {
  const accion = decidirAvisoCoach({ oculta: document.hidden, nativo: esNativo });
  if (accion === 'haptico') haptico.coach();
  else if (accion === 'notificacion') {
    void notificaciones.mostrarCoach({
      titulo: esEntrevista.value ? 'Entrevista del entrenador' : esPlan.value ? 'Plan: tu entrenador ha respondido' : 'Tu entrenador ha respondido',
      // La entrevista habla de salud: nunca se manda su texto a la bandeja
      texto: esEntrevista.value ? 'Respuesta lista' : textoAviso(texto),
      entrenoId: esEntrevista.value || esPlan.value ? undefined : props.entrenoId,
    });
  }
};

// Envuelve el polling: estado de carga y mensaje de error en la burbuja del bot
const followJob = async (jobId: string, botMessageId: number) => {
  isLoading.value = true;
  try {
    await pollJob(jobId, botMessageId);
    if (isFirstMessage.value) {
      isFirstMessage.value = false;
    }
  } catch (error: any) {
    const botMsg = ensureBotMessage(botMessageId);
    botMsg.text = error.message || 'Lo siento, hubo un error al procesar tu mensaje. Por favor, intenta de nuevo.';
    botMsg.isError = true;
    haptico.error();
  } finally {
    // Si otro bucle sigue activo (no debería) no se baja el estado de carga
    if (!pollGuard.busy) isLoading.value = false;
  }
};

// Retoma un job en curso de este entreno (al montar o al volver a la pestaña)
const resumePending = () => {
  if (pollGuard.busy) return;
  const pending = loadPending(scope.value);
  if (!pending) return;
  ensureBotMessage(pending.botMessageId);
  void followJob(pending.jobId, pending.botMessageId);
};

const handleVisibility = () => {
  if (document.hidden) return;
  if (esNativo) void notificaciones.quitarCoach(); // ya se ve la respuesta: fuera el aviso de la bandeja
  wakePoller();
  resumePending();
};

const sendMessage = () => sendText(newMessage.value);

const sendText = async (raw: string) => {
  const userMessage = raw.trim();
  if (!userMessage || isLoading.value) return;

  // Al enviar cualquier cosa desaparecen las respuestas rápidas anteriores
  messages.value.forEach(m => { if (m.quickReplies) m.quickReplies = undefined; });
  // Enviado el estado del día (o cualquier mensaje), ?prompt=hoy ya no hace falta
  if (route.query.prompt) { const { prompt: _p, ...rest } = route.query; void router.replace({ query: rest }); }
  messages.value.push({ id: Date.now(), text: userMessage, isUser: true, timestamp: new Date() });
  newMessage.value = '';
  nextTick(autoResize);
  isLoading.value = true;

  const botMessageId = Date.now() + 1;
  messages.value.push({ id: botMessageId, text: '', isUser: false, timestamp: new Date() });

  try {
    if (!esEntrevista.value && !esPlan.value && !props.entrenoData) {
      throw new Error('Los datos del entrenamiento no están disponibles. Por favor, espera un momento.');
    }

    const currentTraining = {
      entreno: props.entrenoData,
      series: props.series || [],
      ejercicios: props.ejercicios || []
    };

    const rawHistory = messages.value.slice(0, -2);
    const firstUserIndex = rawHistory.findIndex(msg => msg.isUser);
    const validHistory = firstUserIndex !== -1 ? rawHistory.slice(firstUserIndex) : [];

    // Solo los últimos mensajes: el historial largo encarece y ralentiza la respuesta
    const history = trimHistory(validHistory.map(msg => ({
      role: msg.isUser ? 'user' as const : 'assistant' as const,
      content: msg.text
    })));

    // 1) Lanzar trabajo. El requestId hace el envío idempotente: si la petición se repite,
    // el backend devuelve el mismo job en vez de duplicar las series.
    // APK: primera vez que se pregunta al entrenador se pide el permiso de notificaciones (solo si aún se puede preguntar)
    if (esNativo) void notificaciones.solicitarPermiso();
    const requestId = crypto.randomUUID();
    const launch = await apiFetch<{ jobId: string }>('/api/coach', construirPayloadChat({
      modo: props.modo, message: userMessage, history, requestId, tzOffsetMin: desplazamientoLocalMin(), currentTraining,
    }), { timeoutMs: 60_000 });

    // Se guarda el job en curso: si se bloquea la pantalla o se cierra la app, se retoma al volver
    savePending(scope.value, { jobId: launch.jobId, botMessageId, requestId, startedAt: Date.now() });
  } catch (error: any) {
    const botMsg = ensureBotMessage(botMessageId);
    botMsg.text = error.message || 'Lo siento, hubo un error al procesar tu mensaje. Por favor, intenta de nuevo.';
    botMsg.isError = true;
    isLoading.value = false;
    return;
  }

  // 2) Polling hasta que termine
  const pending = loadPending(scope.value);
  if (pending && pending.botMessageId === botMessageId) {
    await followJob(pending.jobId, botMessageId);
  } else {
    isLoading.value = false;
  }
};

const sendQuickReply = (text: string) => {
  void sendText(text);
};

// Reintentar: quita el error y el mensaje del usuario que lo provocó, y lo envía de nuevo
const retryLast = (errorId: number) => {
  if (isLoading.value) return;
  const idx = messages.value.findIndex(m => m.id === errorId);
  const prev = idx > 0 ? messages.value[idx - 1] : undefined;
  if (idx === -1 || !prev?.isUser) return;
  const text = prev.text;
  messages.value.splice(idx - 1, 2);
  void sendText(text);
};
const lastErrorId = computed(() => {
  if (isLoading.value) return null;
  const last = messages.value[messages.value.length - 1];
  return last?.isError ? last.id : null;
});

// Función para manejar Enter
const handleKeyPress = (event: KeyboardEvent) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    sendMessage();
  }
};

const scrollToBottom = () => {
  const scroller = messagesContainer.value?.closest('.sheet-body') as HTMLElement | null;
  if (scroller) scroller.scrollTop = scroller.scrollHeight;
};

// Cargar mensajes al montar el componente
onMounted(() => {
  // Limpia la clave global antigua (antes el historial se compartía entre entrenos)
  ['chatHistory', 'isFirstMessage', 'chatHistoryTimestamp', 'responseId'].forEach(k => localStorage.removeItem(k));
  const { messages: savedMessages, isFirstMessage: savedIsFirstMessage } = chatGPTService.loadMessages(scope.value);
  messages.value = savedMessages;
  isFirstMessage.value = savedIsFirstMessage;
  
  document.addEventListener('visibilitychange', handleVisibility);
  if (isOpen.value) {
    onOpened();
    keyboardInset(true);
  }

  // Si había una respuesta en curso (pantalla bloqueada, app cerrada), se retoma
  resumePending();
});

onUnmounted(() => {
  mounted.value = false;
  pollGuard.cancel();
  wakePoller();
  document.removeEventListener('visibilitychange', handleVisibility);
  keyboardInset(false);
});

// Modificar el watch de messages
watch([messages, isFirstMessage], () => {
  chatGPTService.saveMessages(messages.value, isFirstMessage.value, scope.value);
}, { deep: true });

// Modificar toggleChat
watch(messages, () => {
  nextTick(() => {
    scrollToBottom();
  });
}, { deep: true });

const resetConversation = () => {
  propuestaMsgId.value = null;
  errorPropuesta.value = '';
  messages.value = [];
  isFirstMessage.value = true;
  chatGPTService.clearMessages(scope.value);
  
  // Añadir mensaje de bienvenida
  messages.value.push({
    id: Date.now(),
    text: welcomeMessage.value,
    isUser: false,
    timestamp: new Date()
  });
  nextTick(() => inputRef.value?.focus());
};

</script>

<template>
  <div class="chatbot-root">
    <div class="chat-anuncio" role="status" aria-live="polite" aria-atomic="true">{{ anuncio }}</div>
    <BottomSheet :open="isOpen" :title="esEntrevista ? 'Entrevista' : 'Entrenador'" height="full" @close="closeChat">
      <template #header="{ titleId }">
        <div class="chat-head">
          <h2 :id="titleId" class="chat-title">{{ esEntrevista ? 'Entrevista' : 'Entrenador' }}</h2>
          <span v-if="esEntrevista" class="chat-subtitle">Con tu entrenador</span>
          <span v-else-if="esPlan" class="chat-subtitle">Plan</span>
          <span v-else-if="entrenoData?.Nom" class="chat-subtitle">{{ entrenoData.Nom }}</span>
        </div>
        <button type="button" class="chat-icon-btn" aria-label="Nueva conversación" title="Nueva conversación" @click="resetConversation">
          <RotateCcw :size="20" aria-hidden="true" />
        </button>
      </template>

      <div ref="messagesContainer" class="chat-messages">
        <template v-for="message in messages" :key="message.id">
          <div
            v-show="message.text || message.isUser"
            class="message"
            :class="{ 'user-message': message.isUser, 'bot-message': !message.isUser, 'is-error': message.isError }"
          >
            <div class="message-content">
              <div v-if="message.isError" class="error-line">
                <TriangleAlert :size="16" aria-hidden="true" />
                <span class="message-text">{{ message.text }}</span>
              </div>
              <div v-else-if="message.isUser" class="message-text">{{ message.text }}</div>
              <!-- renderChatMarkdown escapa el HTML antes de aplicar formato -->
              <div v-else class="message-text md" v-html="renderChatMarkdown(message.text)"></div>
              <div class="message-foot">
                <button
                  v-if="message.id === lastErrorId"
                  type="button"
                  class="retry-btn"
                  @click="retryLast(message.id)"
                ><RefreshCw :size="14" aria-hidden="true" />Reintentar</button>
                <time class="message-time">{{ message.timestamp.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) }}</time>
              </div>
              <!-- Línea de estado bajo el texto en streaming mientras corren herramientas -->
              <div v-if="statusLine && !awaitingFirstText && message.id === messages[messages.length - 1]?.id" class="phase-status"><span class="led-dot" aria-hidden="true"></span>{{ statusLine }}</div>
            </div>
          </div>
          <!-- Propuesta del plan creada en este mensaje: nada cambia hasta pulsar el botón -->
          <div v-if="message.id === propuestaMsgId && plan.propuesta.value" class="propuesta-chat">
            <TarjetaPropuesta
              :propuesta="plan.propuesta.value"
              :nivel="3"
              :ocupado="plan.resolviendo.value"
              :sin-red="plan.sinRed.value"
              @aplicar="resolverPropuesta(true)"
              @descartar="resolverPropuesta(false)"
            />
            <p v-if="errorPropuesta" class="propuesta-error" role="alert">{{ errorPropuesta }}</p>
          </div>
        </template>

        <!-- Respuestas rápidas del coach: solo bajo el último mensaje del bot -->
        <div v-if="chipsMessageId !== null" class="chips quick-replies" role="group" aria-label="Respuestas rápidas">
          <button
            v-for="(reply, i) in messages[messages.length - 1].quickReplies"
            :key="reply"
            type="button"
            class="chip"
            :class="{ 'chip--primary': i === 0 }"
            @click="sendQuickReply(reply)"
          >{{ reply }}</button>
        </div>

        <!-- Estado en curso hasta que llega el primer texto -->
        <div v-if="awaitingFirstText" class="message bot-message">
          <div class="message-content">
            <div class="phase-status"><span class="led-dot" aria-hidden="true"></span>{{ statusLine || 'Pensando…' }}</div>
          </div>
        </div>

        <!-- Con bloque activo: estado del día en un toque (energía, tiempo, molestias) -->
        <form v-if="mostrarSelectorHoy" class="estado-hoy" :aria-labelledby="idEstadoHoy" @submit.prevent="enviarEstadoHoy">
          <h3 :id="idEstadoHoy" class="estado-hoy-titulo">¿Cómo vienes hoy?</h3>
          <fieldset class="eh-grupo">
            <legend>Energía</legend>
            <label v-for="o in OPCIONES_ENERGIA" :key="o.valor" class="eh-op"><input v-model="estadoHoy.energia" type="radio" name="eh-energia" :value="o.valor" /><span>{{ o.etiqueta }}</span></label>
          </fieldset>
          <fieldset class="eh-grupo">
            <legend>Tiempo</legend>
            <label v-for="o in OPCIONES_TIEMPO" :key="o.valor" class="eh-op"><input v-model="estadoHoy.tiempo" type="radio" name="eh-tiempo" :value="o.valor" /><span>{{ o.etiqueta }}</span></label>
          </fieldset>
          <fieldset class="eh-grupo">
            <legend>Molestias</legend>
            <label class="eh-op"><input v-model="estadoHoy.molestias" type="radio" name="eh-molestias" :value="false" /><span>No</span></label>
            <label class="eh-op"><input v-model="estadoHoy.molestias" type="radio" name="eh-molestias" :value="true" /><span>Sí</span></label>
          </fieldset>
          <input v-if="estadoHoy.molestias" v-model="estadoHoy.detalleMolestias" type="text" class="eh-texto" maxlength="200" placeholder="¿Dónde? (opcional)" aria-label="Dónde te molesta" enterkeyhint="send" />
          <button type="submit" class="chip chip--primary eh-enviar">Proponer el entreno de hoy</button>
        </form>

        <div v-if="showQuickPrompts" class="chips prompts" role="group" aria-label="Sugerencias">
          <button
            v-for="(prompt, i) in QUICK_PROMPTS"
            :key="prompt"
            type="button"
            class="chip"
            :class="{ 'chip--primary': i === 0 }"
            :disabled="isLoading"
            @click="sendQuickPrompt(prompt)"
          >{{ prompt }}</button>
        </div>
      </div>

      <template #footer>
        <div class="composer">
          <textarea
            ref="inputRef"
            v-model="newMessage"
            class="composer-input"
            rows="1"
            placeholder="Pregunta a tu entrenador"
            aria-label="Mensaje"
            enterkeyhint="send"
            @keydown="handleKeyPress"
            @input="autoResize"
          ></textarea>
          <button
            type="button"
            class="send-btn"
            :disabled="!newMessage.trim() || isLoading"
            aria-label="Enviar"
            @click="sendMessage"
          ><SendHorizontal :size="20" aria-hidden="true" /></button>
        </div>
      </template>
    </BottomSheet>

    <!-- Con la hoja cerrada y una respuesta en curso: aviso discreto sobre la navegación inferior -->
    <Teleport to="body">
      <button v-if="isLoading && !isOpen" type="button" class="working-pill" aria-label="Entrenador respondiendo, abrir chat" @click="openChat">
        <span class="led-dot" aria-hidden="true"></span>Entrenador respondiendo…
      </button>
    </Teleport>
  </div>
</template>

<style src="../styles/chatbot.css"></style>
