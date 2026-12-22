// Mantiene al día el plan mientras la tarjeta de la portada está montada (solo con acceso al entrenador): se pide al montar,
// al vaciarse la cola offline, al volver a la app y al cambiar de día. usePlan ya comparte la lectura en vuelo.
import { onBeforeUnmount, onMounted, watch } from 'vue';
import { useOffline } from './useOffline';

export function useRecargaPlan(hoyLocal: () => string, cargar: (nueva?: boolean) => Promise<void>): void {
  const offline = useOffline();
  let quitar: (() => void) | null = null;
  const alVolver = () => { if (document.visibilityState === 'visible') void cargar(); };
  onMounted(() => {
    void cargar();
    // `true`: una lectura que ya volaba puede ser anterior a lo que se acaba de enviar
    quitar = offline.alVaciarse(() => { void cargar(true); });
    document.addEventListener('visibilitychange', alVolver);
  });
  onBeforeUnmount(() => {
    quitar?.();
    document.removeEventListener('visibilitychange', alVolver);
  });
  watch(hoyLocal, () => { void cargar(); });
}
