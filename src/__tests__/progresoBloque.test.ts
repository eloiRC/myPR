// Seguimiento del plan: vista con nombre y unidad por eje, línea compacta de progreso para el coach y retrocompatibilidad.
import { describe, it, expect } from 'vitest';
import { renderProgresoBloque, COACH_PERSONA } from '../coachPrompt';
import { construirVistaBloque } from '../bloques/vista';
import type { ContextoBloque } from '../bloques/contexto';

const detalle = [
  { exerciseId: 1, e1rmInicio: 100, e1rmAhora: 105, sube: true, unidad: 'kg' as const },
  { exerciseId: 2, e1rmInicio: 60, e1rmAhora: 60, sube: false, unidad: 'kg' as const },
  { exerciseId: 3, e1rmInicio: 40, e1rmAhora: 45, sube: true, unidad: 's' as const },
  { exerciseId: 4, e1rmInicio: null, e1rmAhora: null, sube: null },
];
const ejercicios = new Map([1, 2, 3, 4].map(id => [id, { nombre: ['', 'Press banca', 'Remo', 'Plancha', 'Sentadilla'][id], archivado: false, medida: { unitat: 'reps', usaPes: true } }]));
const cumplimiento = { semanas: [], sesionesPct: 80, volumenPct: 70, ejes: { evaluados: 4, cumplen: 2, progresan: 2, total: 4, detalle } };
const ctx = (cum: unknown = cumplimiento) => ({ estado: { cumplimiento: cum }, ejercicios } as unknown as ContextoBloque);

describe('renderProgresoBloque', () => {
  it('resume % y ejes que mejoran, mayor mejora relativa primero, con su unidad', () => {
    const t = renderProgresoBloque(ctx());
    expect(t).toContain('sesiones 80 %');
    expect(t).toContain('volumen 70 %');
    expect(t).toContain('2 de 4');
    expect(t).toContain('Plancha 40→45 s');
    expect(t).toContain('Press banca 100→105 kg');
    expect(t.indexOf('Plancha')).toBeLessThan(t.indexOf('Press banca')); // +12,5 % frente a +5 %
    expect(t).not.toContain('Remo');
  });
  it('sin detalle ni porcentajes no pinta nada', () => {
    expect(renderProgresoBloque(ctx({ ...cumplimiento, sesionesPct: null, volumenPct: null, ejes: { ...cumplimiento.ejes, detalle: [] } }))).toBe('');
  });
});

describe('vista del bloque: detalle de ejes', () => {
  it('añade el nombre de cada eje sin quitar campos anteriores', () => {
    const c = { disponible: true, bloque: { plan: { sesiones: [], semanas: [] }, blockId: 1, estado: 'activo', version: 1 }, propuesta: null, ejercicios, grupos: new Map(), objetivos: new Map(), semanaObjetivo: null,
      estado: { fase: 'en_curso', semana: null, total: 4, diasQuedan: 0, sesionesHechas: 0, sesionesPrevistas: 3, hechas: [], pendientes: [], omitidas: [], volumenSemana: [], senalesUsuario: [], senales: [], diasSinEntrenar: null, sugerida: null, presupuesto: [], alternativas: [], noRecomendables: [], cumplimiento } } as unknown as ContextoBloque;
    const v = construirVistaBloque(c);
    const d = v.cumplimiento.ejes.detalle;
    expect(d[0]).toMatchObject({ exerciseId: 1, nombre: 'Press banca', e1rmInicio: 100, e1rmAhora: 105, sube: true, unidad: 'kg' });
    expect(d[3]).toMatchObject({ nombre: 'Sentadilla', sube: null });
    expect(v.cumplimiento.ejes.total).toBe(4);
  });
});

describe('prompt: seguimiento', () => {
  it('explica cómo responder a «¿cómo va el plan?»', () => {
    expect(COACH_PERSONA).toContain('SEGUIMIENTO');
    expect(COACH_PERSONA).toContain('get_block');
  });
});
