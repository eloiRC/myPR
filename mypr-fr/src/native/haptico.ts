// Háptica de la app. En el APK usa el plugin Kotlin `Haptico` (primitivas de VibrationEffect.Composition con reservas);
// en la web, navigator.vibrate con patrones cortos equivalentes (y nada donde no exista). Solo importa @capacitor/core
// y vue: lo cargan componentes y composables sin arrastrar el store de auth.
import { ref, readonly } from 'vue';
import { Capacitor, registerPlugin } from '@capacitor/core';

export type Intensidad = 'apagado' | 'suave' | 'normal' | 'fuerte' | 'muyfuerte' | 'maxima';
/** De menor a mayor: el orden es el del slider de Perfil (posición 0 a 5) */
export const INTENSIDADES: readonly Intensidad[] = ['apagado', 'suave', 'normal', 'fuerte', 'muyfuerte', 'maxima'];
export const INTENSIDAD_DEFECTO: Intensidad = 'normal';
export const CLAVE_INTENSIDAD = 'mypr_haptico_intensidad';

export type PatronHaptico = 'tick' | 'hecha' | 'record' | 'finDescanso' | 'borrar' | 'deshacer' | 'error' | 'coach';

/** Un tick por cambio de tarjeta: dos ticks más cerca que esto se funden en un zumbido, así que el segundo se descarta */
export const TICK_MIN_MS = 40;
/** Dos errores seguidos (varios conflictos de un envío, aviso rojo + fallo de borrado) suenan como uno solo */
export const ERROR_MIN_MS = 1000;

/** Patrones de navigator.vibrate: [vibra, pausa, vibra, …] en ms, a intensidad «normal» (suave los acorta; fuerte, muy fuerte y máxima los alargan hasta PULSO_MAX_MS) */
export const PATRONES_WEB: Record<PatronHaptico, number[]> = {
  tick: [8],
  hecha: [25, 30, 40, 50, 30, 50, 15],
  record: [14, 70, 18, 70, 30],
  finDescanso: [400, 150, 400, 150, 700],
  borrar: [30, 80, 25],
  deshacer: [20],
  error: [45, 70, 45],
  coach: [15, 90, 15],
};

/** navigator.vibrate no tiene amplitud: la intensidad acorta o alarga los pulsos (las pausas no cambian) */
const FACTOR_WEB: Record<Exclude<Intensidad, 'apagado'>, number> = { suave: 0.5, normal: 1, fuerte: 1.5, muyfuerte: 2, maxima: 2.5 };
const PULSO_MIN_MS = 5;
/** Un pulso alargado nunca pasa de aquí (un tick de navegación no puede ser un zumbido); los que ya son más largos no se tocan */
export const PULSO_MAX_MS = 120;

export const normalizarIntensidad = (v: unknown): Intensidad =>
  typeof v === 'string' && (INTENSIDADES as readonly string[]).includes(v) ? (v as Intensidad) : INTENSIDAD_DEFECTO;

/** null = no vibrar (intensidad apagada). Los índices pares son pulsos y se escalan; los impares son pausas. */
export const patronWeb = (p: PatronHaptico, i: Intensidad): number[] | null => {
  if (i === 'apagado') return null;
  const f = FACTOR_WEB[i];
  return PATRONES_WEB[p].map((ms, k) => {
    if (k % 2 === 1) return ms;
    return f > 1 ? Math.max(ms, Math.min(Math.round(ms * f), PULSO_MAX_MS)) : Math.max(PULSO_MIN_MS, Math.round(ms * f));
  });
};

/** Duración total de un patrón web, para esperar a que acabe en la secuencia de prueba */
export const duracionWeb = (p: PatronHaptico): number => PATRONES_WEB[p].reduce((a, b) => a + b, 0);

export interface PluginHaptico {
  reproducir(o: { patron: PatronHaptico }): Promise<unknown>;
  configurar(o: { intensidad: Intensidad }): Promise<unknown>;
}

export interface DepsHaptico {
  /** Plugin nativo (APK) o null en la web */
  plugin: PluginHaptico | null;
  /** navigator.vibrate o null si no existe */
  vibrar: ((p: number[]) => unknown) | null;
  ahora: () => number;
  leer: () => string | null;
  guardar: (v: string) => void;
  /** Espera entre patrones de la secuencia de prueba */
  esperar: (ms: number) => Promise<void>;
}

/** Orden y pausa (ms) de la secuencia de «Probar»: de lo más sutil a lo más largo */
export const SECUENCIA_PRUEBA: ReadonlyArray<{ patron: PatronHaptico; pausaMs: number }> = [
  { patron: 'tick', pausaMs: 600 },
  { patron: 'hecha', pausaMs: 700 },
  { patron: 'record', pausaMs: 800 },
  { patron: 'borrar', pausaMs: 700 },
  { patron: 'error', pausaMs: 800 },
  { patron: 'finDescanso', pausaMs: 0 },
];

export function crearHaptico(d: DepsHaptico) {
  const intensidadRef = ref<Intensidad>(normalizarIntensidad(d.leer()));
  let ultimoTick = -Infinity;
  let ultimoError = -Infinity;
  let probando = false;
  const probandoRef = ref(false);

  const sincronizarNativo = () => {
    try {
      void Promise.resolve(d.plugin?.configurar({ intensidad: intensidadRef.value })).catch(() => {});
    } catch { /* plugin no disponible */ }
  };
  sincronizarNativo();

  const soportado = d.plugin !== null || d.vibrar !== null;

  const reproducir = (p: PatronHaptico) => {
    const i = intensidadRef.value;
    if (i === 'apagado') return;
    try {
      if (d.plugin) {
        void Promise.resolve(d.plugin.reproducir({ patron: p })).catch(() => {});
      } else if (d.vibrar) {
        const w = patronWeb(p, i);
        if (w) d.vibrar(w);
      }
    } catch { /* la háptica nunca puede romper la pantalla */ }
  };

  const api = {
    /** Hay algo que hacer vibrar (APK o navegador con vibración) */
    soportado,
    /** true solo en el APK: allí la intensidad se aplica con amplitud real */
    nativo: d.plugin !== null,
    intensidad: readonly(intensidadRef),
    probando: readonly(probandoRef),

    setIntensidad(i: Intensidad) {
      const v = normalizarIntensidad(i);
      intensidadRef.value = v;
      try { d.guardar(v); } catch { /* sin almacenamiento */ }
      sincronizarNativo();
    },

    /** Cambio de tarjeta o de posición: muy ligero y como mucho uno cada TICK_MIN_MS */
    tick() {
      const t = d.ahora();
      if (t - ultimoTick < TICK_MIN_MS) return;
      ultimoTick = t;
      reproducir('tick');
    },
    hecha() { reproducir('hecha'); },
    record() { reproducir('record'); },
    finDescanso() { reproducir('finDescanso'); },
    borrar() { reproducir('borrar'); },
    deshacer() { reproducir('deshacer'); },
    error() {
      const t = d.ahora();
      if (t - ultimoError < ERROR_MIN_MS) return;
      ultimoError = t;
      reproducir('error');
    },
    coach() { reproducir('coach'); },

    /** Reproduce cada patrón en orden, con pausas, para sentirlos uno a uno */
    async probar(): Promise<void> {
      if (probando || intensidadRef.value === 'apagado') return;
      probando = true;
      probandoRef.value = true;
      try {
        for (const { patron, pausaMs } of SECUENCIA_PRUEBA) {
          reproducir(patron);
          // Duración aproximada (la del patrón web, parecida a la nativa) más la pausa para distinguir uno de otro
          if (pausaMs > 0) await d.esperar(duracionWeb(patron) + pausaMs);
        }
      } finally {
        probando = false;
        probandoRef.value = false;
      }
    },
  };
  return api;
}

export type Haptico = ReturnType<typeof crearHaptico>;

const leerLocal = (): string | null => {
  try { return localStorage.getItem(CLAVE_INTENSIDAD); } catch { return null; }
};

export const haptico: Haptico = crearHaptico({
  plugin: Capacitor.isNativePlatform() ? registerPlugin<PluginHaptico>('Haptico') : null,
  vibrar: typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function' ? (p) => navigator.vibrate(p) : null,
  ahora: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
  leer: leerLocal,
  guardar: (v) => { try { localStorage.setItem(CLAVE_INTENSIDAD, v); } catch { /* sin almacenamiento */ } },
  esperar: (ms) => new Promise((r) => setTimeout(r, ms)),
});
