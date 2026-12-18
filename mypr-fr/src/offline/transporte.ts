// Transporte real: traduce las operaciones de la cola a las llamadas del servidor (contrato P4).
// La cola ya manda ids reales y `clientId`; aquí solo se arman los cuerpos.
import { apiFetch } from '../services/api';
import type { Transporte } from './sync';

export const transporteApi: Transporte = {
  crearEntreno: b => apiFetch('/api/nouEntreno', { clientId: b.clientId, data: b.data }, { timeoutMs: 60_000 }),
  editarEntreno: b => apiFetch('/api/editEntreno', b),
  borrarEntreno: b => apiFetch('/api/deleteEntreno', { entrenoId: b.entrenoId }),
  crearSerie: b => apiFetch('/api/novaSerie', b, { timeoutMs: 60_000 }),
  editarSerie: b => apiFetch('/api/editSerie', b),
  borrarSerie: b => apiFetch('/api/deleteSerie', { serieId: b.serieId }),
  marcarSerieCompletada: b => apiFetch('/api/toggleSerieCompletada', b),
  fijarOrdenSeries: b => apiFetch('/api/setOrdenSeries', b),
};
