import { ref, onMounted, onUnmounted, type Ref } from 'vue';

/** Escucha online/offline y avisa del estado. Devuelve la función que cancela la suscripción. */
export function suscribirConexion(
  destino: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>,
  alCambiar: (online: boolean) => void
): () => void {
  const alVolver = () => alCambiar(true);
  const alPerder = () => alCambiar(false);
  destino.addEventListener('online', alVolver);
  destino.addEventListener('offline', alPerder);
  return () => {
    destino.removeEventListener('online', alVolver);
    destino.removeEventListener('offline', alPerder);
  };
}

const hayRed = () => typeof navigator === 'undefined' || navigator.onLine !== false;

/** Estado de conexión del navegador (navigator.onLine + eventos online/offline). */
export function useOnline(): { online: Ref<boolean> } {
  const online = ref(hayRed());
  let cancelar: (() => void) | null = null;

  onMounted(() => {
    online.value = hayRed();
    cancelar = suscribirConexion(window, (v) => { online.value = v; });
  });
  onUnmounted(() => cancelar?.());

  return { online };
}
