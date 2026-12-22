import { onBeforeUnmount, onMounted, ref } from 'vue';
import { apiFetch } from '../services/api';
import { desplazamientoLocalMin, resumenParaGuardar, type ResumenEntrenos } from '../utils/constancia';
import { useOffline } from './useOffline';
import { refrescarLectura, esFalloDeRed } from '../offline/glue';

/** Mensaje de producto: nunca se muestra el texto del servidor (puede ser un error SQL u otro detalle interno). */
export const MENSAJE_ERROR_RESUMEN = 'No se pudo cargar el resumen. Revisa la conexión e inténtalo de nuevo.';

/** Día local de ahora (YYYY-MM-DD) con el desplazamiento del dispositivo */
const hoyLocal = () => new Date(Date.now() + desplazamientoLocalMin() * 60000).toISOString().slice(0, 10);

// Resumen de constancia de la portada (solo lectura). El estado es de la vista: cada llamada crea el suyo.
// Un refresco fallido conserva el último resumen bueno (la vista muestra un aviso con «Reintentar»).
export function useResumenEntrenos() {
  const resumen = ref<ResumenEntrenos | null>(null);
  const cargando = ref(true);
  const error = ref('');
  let ultima = 0; // número de la última petición: las respuestas de peticiones anteriores se descartan
  const offline = useOffline();

  const cargar = async () => {
    const id = ++ultima;
    // Instantánea primero: el último resumen guardado se enseña ya (también sin red) y se refresca después
    if (resumen.value === null) {
      try {
        const guardado = (await offline.cola.value?.db.leerSnapshot())?.resumen as ResumenEntrenos | null | undefined;
        // Una copia antigua puede traer el apodo: se descarta al leer
        if (guardado && id === ultima && resumen.value === null) resumen.value = resumenParaGuardar(guardado);
      } catch { /* sin instantánea: se pide al servidor */ }
    }
    cargando.value = resumen.value === null; // al refrescar no se vuelve al esqueleto
    error.value = '';
    try {
      const pedir = async () => apiFetch<ResumenEntrenos>('/api/getResumenEntrenos', { tzOffsetMin: desplazamientoLocalMin() });
      let r: ResumenEntrenos;
      const c = offline.cola.value;
      if (c) {
        let fresco: ResumenEntrenos | null = null;
        await refrescarLectura(c, async () => { fresco = await pedir(); return { tipo: 'resumen' as const, datos: resumenParaGuardar(fresco) }; });
        r = fresco as unknown as ResumenEntrenos;
      } else r = await pedir();
      if (id === ultima) resumen.value = r;
    } catch (e) {
      console.error('Error al cargar el resumen:', e);
      // Sin red y con un resumen guardado no se avisa: la píldora «Sin conexión» ya lo dice
      if (id === ultima && !(esFalloDeRed(e) && resumen.value)) error.value = MENSAJE_ERROR_RESUMEN;
    } finally {
      if (id === ultima) cargando.value = false;
    }
  };

  // Si la app vuelve del segundo plano en un día posterior al «hoy» del resumen, se recarga para no marcar el día anterior
  const alVolver = () => {
    if (document.visibilityState === 'visible' && resumen.value && hoyLocal() > resumen.value.hoy) cargar();
  };
  onMounted(() => document.addEventListener('visibilitychange', alVolver));
  onBeforeUnmount(() => document.removeEventListener('visibilitychange', alVolver));

  return { resumen, cargando, error, cargar };
}
