// Punto único de las llamadas que ESCRIBEN datos en el servidor.
// Las vistas llaman a estas funciones y no a apiFetch directamente: así, cuando haya
// capa offline (cola de cambios), solo hay que cambiar este módulo. Hoy cada función es
// una llamada directa a la API sin lógica añadida. Las lecturas siguen en las vistas.
import { apiFetch } from './api';

// ---------- Entrenos ----------

export const crearEntreno = () =>
  apiFetch<{ entrenoId: number }>('/api/nouEntreno', {}, { timeoutMs: 60_000 });

/** Edita nombre (opcional), descripción y puntuación del entreno. */
export const editarEntreno = (datos: { entrenoId: number; nom?: string; descripcio: string; puntuacio: number }) =>
  apiFetch<any>('/api/editEntreno', datos);

export const borrarEntreno = (entrenoId: number) =>
  apiFetch('/api/deleteEntreno', { entrenoId });

// ---------- Series ----------

export interface DatosSerieNueva {
  entrenoId: number;
  exerciciId: number;
  kg: number;
  reps: number;
  descansoSeg?: number | null;
}

export const crearSerie = (datos: DatosSerieNueva) =>
  apiFetch<any>('/api/novaSerie', datos, { timeoutMs: 60_000 });

export const editarSerie = (datos: DatosSerieNueva & { serieId: number }) =>
  apiFetch<any>('/api/editSerie', datos);

export const borrarSerie = (serieId: number) =>
  apiFetch<any>('/api/deleteSerie', { serieId });

export const marcarSerieCompletada = (serieId: number, completada: boolean, rir?: number | null) =>
  apiFetch('/api/toggleSerieCompletada', { serieId, completada, ...(rir !== undefined ? { rir } : {}) });

/** Fija el orden completo de las series del entreno (idempotente; lo usará la cola offline). */
export const fijarOrdenSeries = (entrenoId: number, serieIds: number[]) =>
  apiFetch('/api/setOrdenSeries', { entrenoId, serieIds });

export const reordenarSerie = (entrenoId: number, serieId: number, newIndex: number) =>
  apiFetch('/api/reorderSerie', { entrenoId, serieId, newIndex });

// ---------- Ejercicios ----------

export const crearEjercicio = (datos: { nom: string; grupsMusculars: number[]; unitat: string; usaPes: boolean }) =>
  apiFetch<{ exerciciId: number }>('/api/nouExercici', datos, { timeoutMs: 60_000 });

export const editarEjercicio = (datos: {
  exerciciId: number;
  nom: string;
  grupsMusculars: number[];
  unitat: string;
  usaPes: boolean;
  descansoSeg?: number | null;
}) => apiFetch<{ recalculat?: boolean }>('/api/editExercici', datos);

export const archivarEjercicio = (exerciciId: number, archivat: boolean) =>
  apiFetch('/api/archivarExercici', { exerciciId, archivat });

// ---------- Perfil: memoria y modelo del entrenador, temporizador ----------

export const crearMemoria = (datos: { kind: string; text: string }) =>
  apiFetch<{ memoryId: number }>('/api/memory/create', datos, { timeoutMs: 60_000 });

export const actualizarMemoria = (memoryId: number, cambios: object) =>
  apiFetch('/api/memory/update', { memoryId, ...cambios });

export const borrarMemoria = (memoryId: number) =>
  apiFetch('/api/memory/delete', { memoryId });

export const guardarModeloIa = (modelId: string) =>
  apiFetch('/api/updateLlmModel', { modelId });

/** Modelo para crear el plan: id de catálogo, o 'auto' (Automático, NULL en el servidor) */
export const guardarModeloPlanIa = (planModelId: string) =>
  apiFetch('/api/updateLlmModel', { planModelId });

export const guardarAjustesTemporizador = <T = any>(cambio: object) =>
  apiFetch<T>('/api/updateRestTimer', cambio);
