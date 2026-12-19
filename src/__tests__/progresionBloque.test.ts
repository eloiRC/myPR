import { describe, it, expect } from 'vitest';
import { objetivoHoy, type Exposicion } from '../progresion';
import { objetivosDelDia, rangoDeSemana } from '../bloques/progresionBloque';
import { MEDIDA_DEFECTO } from '../medidas';
import type { Eje } from '../bloques/plan';

const DIA = 86400;
const expo = (diasAtras: number, sets: [number, number, number?][]): Exposicion => ({
  fecha: 1_800_000_000 - diasAtras * DIA, sets: sets.map(([kg, reps, rir]) => ({ kg, reps, ...(rir !== undefined ? { rir } : {}) })),
});
const semana = (tipo: any, rir: number, factorVolumen = 1) => ({ tipo, rir, factorVolumen });
const eje: Eje = { exerciseId: 1, repsMin: 6, repsMax: 8 };

describe('progresion.ts: parámetros opcionales compatibles', () => {
  const hist = [expo(3, [[80, 8, 2], [80, 8, 2], [80, 7, 2]]), expo(10, [[80, 8], [80, 7], [80, 7]]), expo(17, [[77.5, 8], [77.5, 8], [77.5, 7]])];
  it('sin opts el resultado es idéntico al de siempre', () => {
    const a = objetivoHoy(hist, MEDIDA_DEFECTO, 'Press banca con barra');
    const b = objetivoHoy(hist, MEDIDA_DEFECTO, 'Press banca con barra', {}, {});
    expect(b).toEqual(a);
  });
  it('un rango impuesto manda sobre el inferido', () => {
    const o = objetivoHoy([expo(3, [[80, 6], [80, 6], [80, 6]])], MEDIDA_DEFECTO, 'Press banca con barra', {}, { rango: { min: 4, max: 6 } });
    expect(o.tipo).toBe('subir_carga');
  });
  it('un incremento impuesto sustituye al del tipo de ejercicio', () => {
    const o = objetivoHoy([expo(3, [[80, 8, 2], [80, 8, 2], [80, 8, 2]])], MEDIDA_DEFECTO, 'Press banca con barra', {}, { rango: { min: 6, max: 8 }, incrementoKg: 5 });
    expect(Math.max(...o.objetivo.map(s => s.kg))).toBe(85);
  });
});

describe('objetivosDelDia', () => {
  it('rango de semana: la intensificación baja 2 repeticiones (mínimo 3)', () => {
    expect(rangoDeSemana(eje, 'acumulacion', MEDIDA_DEFECTO)).toEqual({ min: 6, max: 8 });
    expect(rangoDeSemana(eje, 'intensificacion', MEDIDA_DEFECTO)).toEqual({ min: 4, max: 6 });
    expect(rangoDeSemana({ repsMin: 3, repsMax: 5 }, 'intensificacion', MEDIDA_DEFECTO)).toEqual({ min: 3, max: 3 });
  });
  it('sin historial: calibrar', () => {
    const o = objetivosDelDia(eje, 'Press banca', MEDIDA_DEFECTO, [], semana('acumulacion', 2));
    expect(o.tipo).toBe('calibrar');
    expect(o.normal).toEqual([]);
    expect(o.texto).toContain('calibra');
  });
  it('acumulación: techo del rango con RIR holgado -> sube carga y avisa del siguiente salto', () => {
    const o = objetivosDelDia(eje, 'Press banca con barra', MEDIDA_DEFECTO, [expo(3, [[80, 8, 3], [80, 8, 3], [80, 8, 3]])], semana('acumulacion', 2));
    expect(o.normal.every(s => s.kg > 80)).toBe(true);
    expect(o.texto).toContain('HOY');
  });
  it('doble incremento cuando el RIR medio supera el objetivo en 2 o más', () => {
    const o = objetivosDelDia(eje, 'Press banca con barra', MEDIDA_DEFECTO, [expo(3, [[80, 8, 4], [80, 8, 4], [80, 8, 4]])], semana('acumulacion', 2));
    expect(o.dobleIncremento).toBe(true);
    expect(Math.max(...o.normal.map(s => s.kg))).toBe(85);
  });
  it('descarga: misma carga y menos series (mínimo 2)', () => {
    const o = objetivosDelDia(eje, 'Press banca', MEDIDA_DEFECTO, [expo(3, [[80, 8], [80, 8], [80, 8], [80, 7]])], semana('descarga', 4, 0.5));
    expect(o.tipo).toBe('descarga');
    expect(o.normal.every(s => s.kg === 80)).toBe(true);
    expect(o.normal.length).toBe(2);
  });
  it('competición: activación de 2 series con carga ligera', () => {
    const o = objetivosDelDia(eje, 'Press banca', MEDIDA_DEFECTO, [expo(3, [[100, 6], [100, 6], [100, 5]])], semana('competicion', 3, 0.3));
    expect(o.normal).toHaveLength(2);
    expect(Math.max(...o.normal.map(s => s.kg))).toBeLessThan(100);
  });
  it('eje fijo repite lo último', () => {
    const o = objetivosDelDia({ ...eje, progresion: 'fija' }, 'Press banca', MEDIDA_DEFECTO, [expo(3, [[80, 8, 3], [80, 8, 3]])], semana('acumulacion', 2));
    expect(o.tipo).toBe('fija');
    expect(o.normal).toEqual([{ kg: 80, reps: 8 }, { kg: 80, reps: 8 }]);
  });
  it('variante cansado: misma carga, una serie menos (mínimo 2) y RIR +1', () => {
    const o = objetivosDelDia(eje, 'Press banca con barra', MEDIDA_DEFECTO, [expo(3, [[80, 8, 3], [80, 8, 3], [80, 8, 3], [80, 8, 3]])], semana('acumulacion', 2));
    expect(o.cansado).toHaveLength(3);
    expect(o.cansado.every(s => s.kg === 80)).toBe(true);
    expect(o.rirCansado).toBe(3);
  });
  it('vuelta tras un parón largo reduce la carga', () => {
    const h = [expo(40, [[100, 6, 2], [100, 6, 2], [100, 6, 2]])];
    const normal = objetivosDelDia(eje, 'Press banca con barra', MEDIDA_DEFECTO, h, semana('acumulacion', 2));
    const paron = objetivosDelDia(eje, 'Press banca con barra', MEDIDA_DEFECTO, h, semana('acumulacion', 2), { paronDias: 30 });
    expect(Math.max(...paron.normal.map(s => s.kg))).toBeLessThan(Math.max(...normal.normal.map(s => s.kg)));
  });
  it('reentrada: -15 %', () => {
    const h = [expo(5, [[100, 8, 2], [100, 8, 2], [100, 8, 2]])];
    const o = objetivosDelDia(eje, 'Press banca con barra', MEDIDA_DEFECTO, h, semana('acumulacion', 3), { reentrada: true });
    expect(Math.max(...o.normal.map(s => s.kg))).toBeLessThanOrEqual(87.5);
    expect(o.rirObjetivo).toBeGreaterThanOrEqual(4);
  });
  it('mancuernas: el incremento se cuenta por mancuerna y se muestra en suma (4 kg)', () => {
    const h = [expo(3, [[20, 12, 2], [20, 12, 2], [20, 12, 2]])];
    const o = objetivosDelDia({ ...eje, repsMin: 8, repsMax: 12 }, 'Press inclinado con mancuernas', MEDIDA_DEFECTO, h, semana('acumulacion', 2), { incrementos: { mancuernasEnSuma: true } });
    expect(o.incremento).toBe(4);
  });
});
