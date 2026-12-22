import { apiFetch } from './api';
import type { PeticionEstadisticas, RespEstadisticas, RespRecords } from '../utils/estadisticas';

// Contrato: docs/DISENO-estadisticas-comparar.md §5.2. Solo transporte; la validación y la caché viven en useEstadisticas.
export const pedirEstadisticas = (p: PeticionEstadisticas): Promise<RespEstadisticas> => apiFetch<RespEstadisticas>('/api/getEstadisticas', p);
export const pedirRecords = (tzOffsetMin: number): Promise<RespRecords> => apiFetch<RespRecords>('/api/getRecords', { tzOffsetMin });
