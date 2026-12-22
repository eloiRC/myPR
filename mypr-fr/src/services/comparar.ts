// Cliente de /api/comparar/* (docs/DISENO-estadisticas-comparar.md §5.7). Todo POST con sesión; ids y códigos viajan en el cuerpo.
// Nada de lo que devuelve se guarda: ni localStorage ni IndexedDB ni la cola offline (§4.10: sin copia de la otra persona).
// En desarrollo, `?sim=<escenario>` sustituye al Worker por datos simulados en memoria (services/compararSimulado.ts).
// `import.meta.env.DEV` es false en producción y el bloque se elimina del paquete.
import { apiFetch, ApiError } from './api';
import { desplazamientoLocalMin } from '../utils/constancia';
import { normalizarComparacion, normalizarEstado, type Comparacion, type EstadoComparar } from '../utils/comparar';

export type SemanasComparar = 4 | 12 | 52 | null;
export type PeticionDatos = { semanas: SemanasComparar } | { desde: string; hasta: string };

async function llamar(ruta: string, cuerpo: Record<string, unknown>): Promise<unknown> {
  if (import.meta.env.DEV) {
    const { simulacionActiva } = await import('./compararSimuladoFlag');
    if (simulacionActiva()) {
      const { simular } = await import('./compararSimulado');
      return simular(ruta, cuerpo);
    }
  }
  return apiFetch(`/api/comparar/${ruta}`, cuerpo);
}

export const pedirEstado = async (): Promise<EstadoComparar> => {
  const e = normalizarEstado(await llamar('estado', {}));
  if (!e) throw new ApiError('http', 'Respuesta no válida', 503, false);
  return e;
};
export const guardarApodo = async (apodo: string) => { await llamar('perfil', { apodo }); };
export const crearInvitacion = async (apodo: string, marcas: boolean): Promise<{ id: string; codigo: string; caducaEn: number | null }> => {
  const r = (await llamar('invitar', { apodo, marcas })) as any;
  if (typeof r?.codigo !== 'string' || typeof r?.id !== 'string') throw new ApiError('http', 'Respuesta no válida', 503, false);
  return { id: r.id, codigo: r.codigo, caducaEn: typeof r.caducaEn === 'number' ? (r.caducaEn < 1e11 ? r.caducaEn * 1000 : r.caducaEn) : null };
};
export const probarCodigo = async (codigo: string): Promise<{ apodo: string; caducaEn: number | null }> => {
  const r = (await llamar('codigo', { codigo })) as any;
  if (typeof r !== 'object' || r === null) throw new ApiError('http', 'Respuesta no válida', 503, false);
  return { apodo: typeof r.apodo === 'string' && r.apodo ? r.apodo : 'La otra persona', caducaEn: typeof r.caducaEn === 'number' ? (r.caducaEn < 1e11 ? r.caducaEn * 1000 : r.caducaEn) : null };
};
export const aceptarCodigo = async (codigo: string, apodo: string, marcas: boolean) => { await llamar('aceptar', { codigo, apodo, marcas }); };
export const confirmarRelacion = async (id: string) => { await llamar('confirmar', { id }); };
export const cambiarMarcas = async (id: string, marcas: boolean) => { await llamar('ajustes', { id, marcas }); };
export const terminarRelacion = async (id: string) => { await llamar('terminar', { id }); };

export async function pedirDatos(id: string, p: PeticionDatos): Promise<Comparacion> {
  const c = normalizarComparacion(await llamar('datos', { id, ...p, tzOffsetMin: desplazamientoLocalMin() }));
  if (!c) throw new ApiError('http', 'Respuesta no válida', 503, false);
  return c;
}
