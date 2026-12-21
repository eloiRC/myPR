// Ejercicios principales del plan: normalización del detalle (retrocompatible), orden y textos de la mejora.
import { describe, it, expect } from 'vitest';
import { normalizarEstadoPlan, ordenarEjesMejora, textoEvolucionEje, textoMejoraEje, textoMarca, mejoraEje, grupoEje, type EjeMejora } from '../utils/bloque';

const eje = (o: Partial<EjeMejora> & { exerciseId: number }): EjeMejora => ({ nombre: `Ej ${o.exerciseId}`, inicio: null, ahora: null, sube: null, unidad: 'kg', ...o });

const bloqueRaw = (cumplimiento: unknown) => ({
  disponible: true,
  bloque: { id: 1, nombre: 'B', objetivo: 'fuerza', estado: 'activo', fechaInicio: '2027-01-04', fechaFin: '2027-02-14', diasSemana: 3, fase: 'en_curso', semanaActual: 2, totalSemanas: 6, sesiones: [], semanas: [] },
  cumplimiento, cambios: [], propuestaPendiente: null, hoy: '2027-01-13',
});
const cumpl = (detalle: unknown) => ({ sesionesPct: 80, volumenPct: 70, ejes: { evaluados: 3, cumplen: 2, progresan: 1, total: 3, ...(detalle === undefined ? {} : { detalle }) } });

describe('normalizar el detalle de ejes', () => {
  it('lee nombre, marcas y unidad', () => {
    const c = normalizarEstadoPlan(bloqueRaw(cumpl([
      { exerciseId: 1, nombre: 'Press banca', e1rmInicio: 100, e1rmAhora: 105, sube: true, unidad: 'kg' },
      { exerciseId: 2, nombre: 'Plancha', e1rmInicio: 40, e1rmAhora: 45, sube: true, unidad: 's' },
    ]))).bloque?.cumplimiento;
    expect(c?.ejes?.detalle).toEqual([
      { exerciseId: 1, nombre: 'Press banca', inicio: 100, ahora: 105, sube: true, unidad: 'kg' },
      { exerciseId: 2, nombre: 'Plancha', inicio: 40, ahora: 45, sube: true, unidad: 's' },
    ]);
  });
  it('Worker anterior (sin detalle, sin nombre ni unidad): no rompe y usa valores por defecto', () => {
    const sin = normalizarEstadoPlan(bloqueRaw(cumpl(undefined))).bloque?.cumplimiento;
    expect(sin?.ejes).toEqual({ suben: 1, total: 3 });
    const viejo = normalizarEstadoPlan(bloqueRaw(cumpl([{ exerciseId: 7, e1rmInicio: 50, e1rmAhora: 55, sube: true }]))).bloque?.cumplimiento;
    expect(viejo?.ejes?.detalle?.[0]).toMatchObject({ nombre: 'Ejercicio 7', unidad: 'kg', sube: true });
  });
  it('descarta basura y no da por mejorado lo que no tiene las dos marcas', () => {
    const c = normalizarEstadoPlan(bloqueRaw(cumpl([null, 'x', { nombre: 'sin id' }, { exerciseId: 3, e1rmInicio: null, e1rmAhora: 50, sube: true, unidad: 'raro' }]))).bloque?.cumplimiento;
    expect(c?.ejes?.detalle).toEqual([{ exerciseId: 3, nombre: 'Ejercicio 3', inicio: null, ahora: 50, sube: null, unidad: 'kg' }]);
  });
});

describe('orden y textos de la mejora', () => {
  const ejes = [
    eje({ exerciseId: 1, nombre: 'Sentadilla', inicio: 100, ahora: 110, sube: true }),   // +10 %
    eje({ exerciseId: 2, nombre: 'Remo', inicio: 60, ahora: 60, sube: false }),
    eje({ exerciseId: 3, nombre: 'Zancadas', sube: null }),
    eje({ exerciseId: 4, nombre: 'Plancha', inicio: 40, ahora: 50, sube: true, unidad: 's' }), // +25 %
    eje({ exerciseId: 5, nombre: 'Banca', inicio: 80, ahora: 78, sube: false }),
  ];
  it('mejoran primero (mayor mejora relativa arriba), luego los que no, al final los sin datos', () => {
    expect(ordenarEjesMejora(ejes).map((e) => e.nombre)).toEqual(['Plancha', 'Sentadilla', 'Banca', 'Remo', 'Zancadas']);
    expect(ejes.map((e) => e.nombre)[0]).toBe('Sentadilla'); // no muta la entrada
    expect(ordenarEjesMejora(ejes).map(grupoEje)).toEqual(['mejora', 'mejora', 'sin-mejora', 'sin-mejora', 'sin-datos']);
  });
  it('mejora en kg con 1 decimal y % redondeado, con coma decimal', () => {
    const e = eje({ exerciseId: 1, inicio: 82.5, ahora: 86.25, sube: true });
    expect(mejoraEje(e)).toEqual({ abs: 3.8, pct: 5 });
    expect(textoMejoraEje(e)).toBe('+3,8 kg (+5 %)');
    expect(textoEvolucionEje(e)).toBe('82,5 → 86,3 kg');
  });
  it('unidades de tiempo, distancia, carga equivalente y repeticiones', () => {
    expect(textoMejoraEje(eje({ exerciseId: 1, inicio: 40, ahora: 50, sube: true, unidad: 's' }))).toBe('+10 s (+25 %)');
    expect(textoMejoraEje(eje({ exerciseId: 1, inicio: 100, ahora: 125, sube: true, unidad: 'm' }))).toBe('+25 m (+25 %)');
    expect(textoMarca(60, 'carga')).toBe('60 kg eq.');
    expect(textoEvolucionEje(eje({ exerciseId: 1, inicio: 8, ahora: 10, sube: true, unidad: 'reps' }))).toBe('8 → 10 reps');
  });
  it('los que no mejoran, en tono neutro y sin cifras negativas; sin datos lo dice claro', () => {
    expect(textoMejoraEje(eje({ exerciseId: 1, inicio: 60, ahora: 60, sube: false }))).toBe('sin cambios');
    expect(textoMejoraEje(eje({ exerciseId: 1, inicio: 80, ahora: 78, sube: false }))).toBe('sin mejora');
    expect(textoMejoraEje(eje({ exerciseId: 1, sube: null }))).toBe('');
    expect(textoEvolucionEje(eje({ exerciseId: 1, sube: null }))).toBe('aún sin datos para comparar');
  });
  it('inicio 0 no da porcentaje', () => {
    expect(mejoraEje({ inicio: 0, ahora: 10 })).toEqual({ abs: 10, pct: null });
    expect(textoMejoraEje(eje({ exerciseId: 1, inicio: 0, ahora: 10, sube: true }))).toBe('+10 kg');
  });
});
