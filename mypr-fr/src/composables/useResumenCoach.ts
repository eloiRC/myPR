import { ref } from 'vue';
import { esFalloDeRed, TEXTO_NECESITA_CONEXION } from '../offline/glue';
import { MENSAJE_ERROR_CARGA, MENSAJE_ERROR_GENERAR, type OpcionesPedir, type RespuestaResumen } from '../utils/coachResumen';

/**
 * Estado de un resumen del entrenador IA (de entreno o semanal). `leer` pide lo guardado y las cifras sin llamar al modelo;
 * `generar` redacta (o devuelve lo guardado) y `regenerar` fuerza una redacción nueva. El estado es de quien lo crea.
 * Las respuestas de peticiones anteriores a la última se descartan. Un fallo no borra lo que ya se mostraba.
 */
export function useResumenCoach<D>(pedir: (o: OpcionesPedir) => Promise<RespuestaResumen<D>>) {
  const resp = ref<RespuestaResumen<D> | null>(null);
  const cargando = ref(false);
  const generando = ref(false);
  const error = ref('');
  /** El fallo es de red: se muestra como aviso neutro, no como error */
  const sinRed = ref(false);
  let ultima = 0;

  const ejecutar = async (o: OpcionesPedir, mensaje: string, bandera: typeof cargando) => {
    // Anti doble clic: redactar o regenerar mientras ya hay una petición en vuelo no hace nada (leer sí puede relevar a otra lectura)
    if (!o.soloLeer && (generando.value || cargando.value)) return;
    const id = ++ultima;
    bandera.value = true;
    error.value = '';
    sinRed.value = false;
    try {
      const r = await pedir(o);
      if (id === ultima) resp.value = r;
    } catch (e) {
      console.error('Error en el resumen del coach:', e);
      if (id === ultima) {
        sinRed.value = esFalloDeRed(e);
        error.value = sinRed.value ? `${TEXTO_NECESITA_CONEXION} para ver este resumen.` : mensaje;
      }
    } finally {
      if (id === ultima) { cargando.value = false; generando.value = false; }
    }
  };

  const leer = () => ejecutar({ soloLeer: true }, MENSAJE_ERROR_CARGA, cargando);
  const generar = () => ejecutar({}, MENSAJE_ERROR_GENERAR, generando);
  const regenerar = () => ejecutar({ regenerar: true }, MENSAJE_ERROR_GENERAR, generando);
  /** Olvida lo mostrado (p. ej. al cambiar de semana) y descarta lo que esté en vuelo */
  const reiniciar = () => { ultima++; resp.value = null; cargando.value = false; generando.value = false; error.value = ''; sinRed.value = false; };

  return { resp, cargando, generando, error, sinRed, leer, generar, regenerar, reiniciar };
}
