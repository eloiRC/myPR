import { describe, it, expect } from 'vitest';
import {
  plantillaSemanas, sumaDias, lunesDe, esLunes, inicioPorDefecto, indiceSemanaDe, proposeBlockInput, proposeBlockChangeInput,
  normalizarPropuesta, aplicarCambio, resumenPlan, volumenSemana, zodErrores, MAX_PLAN_BYTES,
  type ContextoPlan, type EjercicioCat, type PlanJson, type BloqueMeta,
} from '../bloques/plan';

// Lunes 4-ene-2027; hoy = miércoles 30-dic-2026
const HOY = '2026-12-30';
const ej = (id: number, nombre: string, grupos: number[]): EjercicioCat => ({ id, nombre, unitat: 'reps', usaPes: true, archivado: false, grupos });
const catalogo = new Map<number, EjercicioCat>([
  [1, ej(1, 'Press banca', [1, 2])], [2, ej(2, 'Remo polea', [3])], [3, ej(3, 'Sentadilla', [4])], [4, ej(4, 'Peso muerto rumano', [5])],
  [5, { ...ej(5, 'Press viejo', [1]), archivado: true }],
]);
const grupos = new Map<number, string>([[1, 'Pectoral'], [2, 'Hombros'], [3, 'Dorsales'], [4, 'Cuádriceps'], [5, 'Femoral']]);
const ctx = (extra: Partial<ContextoPlan> = {}): ContextoPlan => ({ hoy: HOY, catalogo, grupos, medias: new Map([[1, 8], [3, 10], [4, 9]]), ...extra });
const entrada = (extra: Record<string, unknown> = {}) => proposeBlockInput.parse({
  nombre: 'Base', objetivo: 'hipertrofia', semanas: 4, diasSemana: 2, motivo: 'Probar',
  sesiones: [
    { clave: 'T', nombre: 'Torso', grupos: [1, 3], ejes: [{ exerciseId: 1, repsMin: 6, repsMax: 8 }, { exerciseId: 2, repsMin: 8, repsMax: 12 }] },
    { clave: 'P', nombre: 'Pierna', grupos: [4, 5], ejes: [{ exerciseId: 3, repsMin: 6, repsMax: 8 }, { exerciseId: 4, repsMin: 8, repsMax: 10 }] },
  ],
  ...extra,
});

describe('fechas y plantillas', () => {
  it('calcula lunes y fechas', () => {
    expect(lunesDe('2026-12-30')).toBe('2026-12-28');
    expect(esLunes('2027-01-04')).toBe(true);
    expect(esLunes('2027-01-06')).toBe(false);
    expect(sumaDias('2026-12-30', 3)).toBe('2027-01-02');
  });
  it('plantillas sin competición', () => {
    expect(plantillaSemanas(4, false)).toEqual(['acumulacion', 'acumulacion', 'intensificacion', 'descarga']);
    expect(plantillaSemanas(6, false).at(-1)).toBe('descarga');
  });
  it('plantillas con competición terminan en puesta a punto y competición', () => {
    for (const n of [2, 3, 4, 6, 8, 10, 12]) {
      const t = plantillaSemanas(n, true);
      expect(t).toHaveLength(n);
      expect(t.slice(-2)).toEqual(['puesta_a_punto', 'competicion']);
    }
  });
  it('inicio por defecto: lunes o martes -> ese lunes, otro día -> el lunes siguiente', () => {
    expect(inicioPorDefecto('2026-12-28')).toBe('2026-12-28');
    expect(inicioPorDefecto('2026-12-29')).toBe('2026-12-28');
    expect(inicioPorDefecto('2026-12-30')).toBe('2027-01-04');
  });
});

describe('normalizarPropuesta', () => {
  it('completa semanas, RIR y volumen', () => {
    const r = normalizarPropuesta(entrada(), ctx());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.meta.fechaInicio).toBe('2027-01-04');
    expect(r.meta.fechaFin).toBe('2027-01-31');
    expect(r.plan.semanas.map(s => s.tipo)).toEqual(['acumulacion', 'acumulacion', 'intensificacion', 'descarga']);
    expect(r.plan.semanas[3].rir).toBeGreaterThanOrEqual(3);
    expect(Object.keys(r.plan.volumenBase).length).toBeGreaterThan(0);
    expect(JSON.stringify(r.plan).length).toBeLessThan(MAX_PLAN_BYTES);
    expect(indiceSemanaDe(r.plan, '2027-01-12')).toBe(1);
  });
  it('agrupa TODOS los errores con su corrección', () => {
    const r = normalizarPropuesta(entrada({ semanas: 10, diasSemana: 0, fechaInicio: '2027-01-06', sesiones: [
      { clave: 'T', nombre: 'Torso', grupos: [99], ejes: [{ exerciseId: 999, repsMin: 6, repsMax: 8 }, { exerciseId: 5, repsMin: 6, repsMax: 8 }] },
      { clave: 'T', nombre: 'Otra', grupos: [1], ejes: [{ exerciseId: 1, repsMin: 8, repsMax: 6 }] },
    ] }), ctx());
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const t = r.errores.join('\n');
    expect(t).toContain('semanas 10: el máximo sin fecha de competición es 8');
    expect(t).toContain('diasSemana 0 no es válido: indica 1 a 6');
    expect(t).toContain('fechaInicio 2027-01-06 no es lunes');
    expect(t).toContain('Clave de sesión repetida "T"');
    expect(t).toContain('grupos 99 no existe');
    expect(t).toContain('exerciseId 999 no está en el catálogo');
    expect(t).toMatch(/archivado/i);
    expect(r.errores.length).toBeGreaterThanOrEqual(6);
  });
  it('con fecha de competición añade puesta a punto y competición', () => {
    const r = normalizarPropuesta(entrada({ semanas: 5, hyroxFecha: '2027-02-06', hyroxCategoria: 'Open' }), ctx());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.meta.fechaCompeticion).toBe('2027-02-06');
    expect(r.plan.semanas.at(-1)!.tipo).toBe('competicion');
    expect(r.plan.semanas.at(-2)!.tipo).toBe('puesta_a_punto');
  });
  it('competición anterior al lunes de inicio: aviso correcto', () => {
    const r = normalizarPropuesta(entrada({ hyroxFecha: '2027-01-02' }), ctx());
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.avisos.join(' ')).toContain('cae antes del inicio del bloque');
  });
  it('rechaza una competición ya pasada', () => {
    const r = normalizarPropuesta(entrada({ hyroxFecha: '2026-11-01' }), ctx());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errores.join(' ')).toContain('hyroxFecha 2026-11-01 ya ha pasado. Usa null si no hay competición.');
  });
  it('sin historial: semana 1 de calibración', () => {
    const r = normalizarPropuesta(entrada(), ctx({ medias: new Map(), sinHistorial: true }));
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.plan.semanas[0].nota).toContain('Calibración'); expect(r.plan.semanas[0].rir).toBeGreaterThanOrEqual(3); }
  });
  it('resumen legible y acotado', () => {
    const r = normalizarPropuesta(entrada(), ctx());
    if (!r.ok) throw new Error('debía ser válida');
    const t = resumenPlan(r.plan, r.meta, catalogo, grupos);
    expect(t).toContain('Base');
    expect(t).toContain('Press banca');
    expect(t.length).toBeLessThanOrEqual(1500);
  });
  it('zod: errores en español con ruta', () => {
    const p = proposeBlockInput.safeParse({ nombre: 'x', objetivo: 'hipertrofia', semanas: 'cuatro', diasSemana: 2, sesiones: [], motivo: 'm' });
    expect(p.success).toBe(false);
    if (!p.success) expect(zodErrores(p.error).join(' ')).toContain('semanas');
  });
});

describe('aplicarCambio', () => {
  const base = () => {
    const r = normalizarPropuesta(entrada({ semanas: 6 }), ctx());
    if (!r.ok) throw new Error('base');
    return { plan: r.plan as PlanJson, meta: r.meta as BloqueMeta };
  };
  const cc = (extra = {}) => ({ ...ctx({ hoy: '2027-01-13' }), entrenosEstaSemana: 1, ...extra });
  const cambio = (c: Record<string, unknown>) => proposeBlockChangeInput.parse({ motivo: 'm', ...c });

  it('no modifica el original y desplaza semanas', () => {
    const a = base();
    const copia = JSON.stringify(a.plan);
    const r = aplicarCambio(a, cambio({ desplazarSemanas: 1 }), cc());
    expect(JSON.stringify(a.plan)).toBe(copia);
    expect(r.ok).toBe(true);
    if (!r.ok || r.tipo !== 'cambiar') return;
    expect(r.plan.semanas).toHaveLength(7);
    expect(r.meta.fechaFin).toBe(sumaDias(a.meta.fechaFin, 7));
    expect(r.plan.semanas.map(s => s.n)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
  it('descargaAhora mete una descarga', () => {
    const a = base();
    const r = aplicarCambio(a, cambio({ descargaAhora: true }), cc());
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.plan.semanas.filter(s => s.tipo === 'descarga').length).toBeGreaterThanOrEqual(2);
  });
  it('cerrar es independiente', () => {
    const r = aplicarCambio(base(), cambio({ cerrar: true }), cc());
    expect(r.ok && r.tipo).toBe('cerrar');
    const mal = aplicarCambio(base(), cambio({ cerrar: true, diasSemana: 3 }), cc());
    expect(mal.ok).toBe(false);
  });
  it('descargaAhora respeta el tope de semanas', () => {
    let a = base();
    for (let i = 0; i < 6; i++) { const r = aplicarCambio(a, cambio({ extenderSemanas: 1 }), cc()); if (r.ok) a = { plan: r.plan, meta: r.meta }; }
    const r = aplicarCambio(a, cambio({ descargaAhora: true }), cc());
    if (a.plan.semanas.length + 1 > 11) expect(r.ok).toBe(false);
  });
  it('un cambio vacío da error', () => {
    const r = aplicarCambio(base(), cambio({}), cc());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errores.join(' ')).toContain('Indica al menos un cambio');
  });
  it('no se pueden editar semanas pasadas', () => {
    const r = aplicarCambio(base(), cambio({ semanas: [{ n: 1, tipo: 'descarga' }] }), cc());
    expect(r.ok).toBe(false);
  });
  it('volumen y diasSemana se aplican', () => {
    const r = aplicarCambio(base(), cambio({ volumen: [{ grupoId: 1, min: 10, max: 14 }], diasSemana: 3 }), cc());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.plan.diasSemana).toBe(3);
    expect(r.plan.volumenBase['1']).toEqual([10, 14]);
    expect(volumenSemana(r.plan, 4)['1'][1]).toBeGreaterThan(0);
  });
  it('cambiar un eje por uno archivado o inexistente falla', () => {
    const r = aplicarCambio(base(), cambio({ ejes: [{ accion: 'cambiar', exerciseId: 1, nuevoExerciseId: 5 }] }), cc());
    expect(r.ok).toBe(false);
  });
});
