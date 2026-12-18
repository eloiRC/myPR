import { ref, readonly } from 'vue';
import { haptico } from '../native/haptico';

export const DESHACER_MS = 6000;

interface Pendiente {
  mensaje: string;
  revertir: () => void;
  confirmar: () => Promise<void>;
  timer: ReturnType<typeof setTimeout>;
  /** Borrado en la cola offline: «deshacer» quita la operación aplazada; no hay nada que confirmar (la cola la envía al vencer) */
  cola?: { deshacer: () => Promise<boolean>; yaNoSePuede: () => void };
}

const actual = ref<{ mensaje: string } | null>(null);
let pendiente: Pendiente | null = null;

async function ejecutar(p: Pendiente) {
  if (p.cola) return;
  try {
    await p.confirmar();
  } catch (err) {
    console.error('No se pudo completar el borrado', err);
    haptico.error();
    p.revertir();
  }
}

/** Confirma ya el borrado pendiente (si lo hay), sin esperar al temporizador. */
export function confirmarPendiente() {
  if (!pendiente) return;
  const p = pendiente;
  pendiente = null;
  actual.value = null;
  clearTimeout(p.timer);
  void ejecutar(p);
}

/**
 * Borra "con red": `aplicar` quita el elemento de la pantalla al instante y el borrado real
 * (`confirmar`) se retrasa unos segundos para poder deshacerlo. Si falla, se llama a `revertir`.
 */
export function eliminarConDeshacer(opts: {
  mensaje: string;
  aplicar: () => void;
  revertir: () => void;
  confirmar: () => Promise<void>;
}) {
  confirmarPendiente();
  opts.aplicar();
  haptico.borrar();
  const p: Pendiente = {
    mensaje: opts.mensaje,
    revertir: opts.revertir,
    confirmar: opts.confirmar,
    timer: setTimeout(confirmarPendiente, DESHACER_MS),
  };
  pendiente = p;
  actual.value = { mensaje: opts.mensaje };
}

/**
 * Borrado ya encolado con retardo (`noAntesDe`): la pantalla ya lo ha quitado; durante unos segundos se puede deshacer.
 * `deshacer` devuelve false si la operación ya salió (o se compactó): entonces se avisa con `yaNoSePuede`.
 * No hace falta confirmar al cerrar la pestaña: la operación está en IndexedDB y la cola la envía al vencer.
 */
export function ofrecerDeshacerCola(opts: {
  mensaje: string;
  deshacer: () => Promise<boolean>;
  yaNoSePuede: () => void;
  /** Se llama tras deshacer con éxito, para volver a pintar el elemento */
  alDeshacer: () => void;
}) {
  confirmarPendiente();
  haptico.borrar();
  const p: Pendiente = {
    mensaje: opts.mensaje,
    revertir: opts.alDeshacer,
    confirmar: async () => {},
    timer: setTimeout(confirmarPendiente, DESHACER_MS),
    cola: { deshacer: opts.deshacer, yaNoSePuede: opts.yaNoSePuede },
  };
  pendiente = p;
  actual.value = { mensaje: opts.mensaje };
}

export function deshacerPendiente() {
  if (!pendiente) return;
  const p = pendiente;
  pendiente = null;
  actual.value = null;
  clearTimeout(p.timer);
  if (p.cola) {
    const c = p.cola;
    void c.deshacer()
      .then(ok => { if (ok) { haptico.deshacer(); p.revertir(); } else c.yaNoSePuede(); })
      .catch(() => c.yaNoSePuede());
    return;
  }
  haptico.deshacer();
  p.revertir();
}

if (typeof window !== 'undefined') {
  // Modo solo en línea (sin cola): si se cierra o recarga la pestaña, el borrado pendiente se confirma en lugar de perderse.
  // Con la cola offline no hace falta: el borrado ya está guardado.
  window.addEventListener('pagehide', confirmarPendiente);
}

export function useDeshacer() {
  return { actual: readonly(actual), deshacer: deshacerPendiente };
}
