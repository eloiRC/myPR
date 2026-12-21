// Detalle de ejes del cumplimiento: unidad según el peso real, semanas ligeras fuera de «ahora» y umbral de mejora.
import { describe, it, expect } from 'vitest';
import { estadoBloque, esMejora, type FilaBloque } from '../bloques/estado';
import { normalizarPropuesta, proposeBlockInput } from '../bloques/plan';
import { numeroDia } from '../resumen';
import { renderPlanActivo } from '../coachPrompt';
import type { ContextoBloque } from '../bloques/contexto';
import { MEDIDA_DEFECTO } from '../medidas';

const cat = new Map([
  [1, { id: 1, nombre: 'Dominadas', unitat: 'reps' as const, usaPes: true, archivado: false, grupos: [1] }],
  [2, { id: 2, nombre: 'Plancha', unitat: 's' as const, usaPes: false, archivado: false, grupos: [1] }],
  [3, { id: 3, nombre: 'Sentadilla', unitat: 'reps' as const, usaPes: true, archivado: false, grupos: [1] }],
]);
const grupos = new Map([[1, 'Espalda']]);
const r = normalizarPropuesta(proposeBlockInput.parse({
  nombre: 'B', objetivo: 'hipertrofia', semanas: 6, diasSemana: 3, motivo: 'm', fechaInicio: '2027-01-04',
  sesiones: [{ clave: 'T', nombre: 'T', grupos: [1], ejes: [1, 2, 3].map(id => ({ exerciseId: id, repsMin: 6, repsMax: 8 })) }],
}), { hoy: '2026-12-30', catalogo: cat, grupos, medias: new Map() });
if (!r.ok) throw new Error('plan');
const ts = (d: string) => numeroDia(d) * 86400 + 12 * 3600;
let n = 1;
const fila = (dia: string, id: number, kg: number, reps: number): FilaBloque => {
  const c = cat.get(id)!;
  return { entrenoId: n++, data: ts(dia), ejercicioId: id, nombre: c.nombre, kg, reps, carga: kg * reps, unitat: c.unitat, usaPes: c.usaPes, grupos: [1], archivado: false, rir: 2 };
};
const estado = (hoy: string, filas: FilaBloque[]) => estadoBloque({
  plan: r.plan, meta: r.meta, bloqueId: 1, filas, entrenos: [], ultimoEntreno: null,
  catalogo: new Map([...cat].map(([id, e]) => [id, { nombre: e.nombre, archivado: false }])), grupos, hoy, tzOffsetMin: 0,
});
const det = (e: ReturnType<typeof estado>, id: number) => e.cumplimiento.ejes.detalle.find(d => d.exerciseId === id)!;

describe('unidad y comparabilidad (M1)', () => {
  it('dominadas a 0 kg: reps, no kg', () => {
    const e = estado('2027-01-20', [fila('2027-01-05', 1, 0, 8), fila('2027-01-13', 1, 0, 12)]);
    expect(det(e, 1)).toMatchObject({ unidad: 'reps', e1rmInicio: 8, e1rmAhora: 12, sube: true });
  });
  it('plancha 40 → 60 s: segundos', () => {
    const e = estado('2027-01-20', [fila('2027-01-05', 2, 0, 40), fila('2027-01-13', 2, 0, 60)]);
    expect(det(e, 2)).toMatchObject({ unidad: 's', sube: true });
  });
  it('de 0 kg a lastre no es comparable', () => {
    const e = estado('2027-01-20', [fila('2027-01-05', 1, 0, 12), fila('2027-01-13', 1, 5, 8)]);
    expect(det(e, 1)).toMatchObject({ unidad: 'kg', sube: null });
  });
});

describe('semanas ligeras (M2)', () => {
  it('una descarga final no quita la mejora', () => {
    const e = estado('2027-02-10', [fila('2027-01-05', 3, 100, 5), fila('2027-01-13', 3, 110, 5), fila('2027-02-09', 3, 85, 5)]);
    expect(det(e, 3).sube).toBe(true);
    expect(det(e, 3).e1rmAhora).toBeGreaterThan(det(e, 3).e1rmInicio!);
  });
});

describe('umbral de mejora (m2)', () => {
  it('menos de 0,5 o de 0,5 % no cuenta', () => {
    expect(esMejora(100, 100.4)).toBe(false);
    expect(esMejora(200, 200.8)).toBe(false); // +0,4 %
    expect(esMejora(100, 100.5)).toBe(true);
    expect(esMejora(8, 9)).toBe(true);
    expect(esMejora(60, 59)).toBe(false);
  });
});

describe('línea de progreso en el prompt (m3, m4, m5)', () => {
  const ctx = (hoy: string, filas: FilaBloque[]): ContextoBloque => ({
    disponible: true, bloque: { blockId: 1, userId: 1, estado: 'activo', plan: r.plan, version: 1, motivoCierre: null, createdAt: 1, updatedAt: 1, closedAt: null, ...r.meta } as never,
    propuesta: null, estado: estado(hoy, filas), semanaObjetivo: null, objetivos: new Map(), grupos,
    ejercicios: new Map([...cat].map(([id, e]) => [id, { nombre: e.nombre, archivado: false, medida: MEDIDA_DEFECTO }])),
  });
  const filas = [fila('2027-01-05', 3, 100, 5), fila('2027-01-13', 3, 110, 5), fila('2027-01-13', 1, 0, 8)];
  it('va dentro de PLAN ACTIVO, con semanas cerradas y sin datos', () => {
    const t = renderPlanActivo(ctx('2027-01-20', filas), '2027-01-20');
    expect(t).toContain('Progreso del bloque');
    expect(t).toContain('solo semanas cerradas');
    expect(t).toContain('Sentadilla');
    expect(t).toMatch(/2 aún sin datos para comparar/);
  });
  it('con el bloque terminado también', () => {
    expect(renderPlanActivo(ctx('2027-03-10', filas), '2027-03-10')).toContain('Progreso del bloque');
  });
});
