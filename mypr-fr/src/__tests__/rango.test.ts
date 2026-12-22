import { describe, it, expect } from 'vitest';
import {
  rangoDePreset, esFechaValida, validarRangoManual, seleccionDeConsulta, consultaDeSeleccion, rangoDeSeleccion, claveRango,
  ultimoDomingoCerrado, ampliarASemanas, ultimasSemanas, sumarDias, diasEntre, lunesDe, domingoDe, fechaLocal, textoRangoFechas, textoPeriodo, semanasDeValor, OPCIONES_COMPARAR, OPCIONES_ESTADISTICAS,
} from '../utils/rango';

describe('presets', () => {
  const hoy = '2026-12-21';
  it('incluyen hoy y los días anteriores', () => {
    expect(rangoDePreset('7d', hoy)).toEqual({ desde: '2026-12-15', hasta: hoy });
    expect(rangoDePreset('30d', hoy)).toEqual({ desde: '2026-11-22', hasta: hoy });
    expect(rangoDePreset('90d', hoy)).toEqual({ desde: '2026-09-23', hasta: hoy });
    expect(rangoDePreset('1a', hoy)).toEqual({ desde: '2025-12-22', hasta: hoy });
    expect(diasEntre('2025-12-22', hoy)).toBe(365);
  });
  it('todo no tiene inicio', () => {
    expect(rangoDePreset('todo', hoy)).toEqual({ desde: null, hasta: hoy });
  });
  it('cruzan el cambio de año', () => {
    expect(rangoDePreset('7d', '2027-01-03')).toEqual({ desde: '2026-12-28', hasta: '2027-01-03' });
    expect(rangoDePreset('30d', '2027-01-10')).toEqual({ desde: '2026-12-12', hasta: '2027-01-10' });
  });
  it('29 de febrero: año bisiesto y no bisiesto', () => {
    expect(rangoDePreset('7d', '2028-03-02')).toEqual({ desde: '2028-02-25', hasta: '2028-03-02' });
    expect(rangoDePreset('7d', '2027-03-02')).toEqual({ desde: '2027-02-24', hasta: '2027-03-02' });
    expect(rangoDePreset('1a', '2028-02-29')).toEqual({ desde: '2027-03-02', hasta: '2028-02-29' });
    expect(sumarDias('2028-02-28', 1)).toBe('2028-02-29');
    expect(sumarDias('2027-02-28', 1)).toBe('2027-03-01');
  });
});

describe('fechas inválidas', () => {
  it('esFechaValida rechaza formatos y días imposibles', () => {
    for (const f of ['2026-02-30', '2027-02-29', '2026-13-01', '2026-00-10', '26-01-01', '2026-1-1', '', 'hoy', '2026-12-21T00:00']) expect(esFechaValida(f)).toBe(false);
    expect(esFechaValida('2028-02-29')).toBe(true);
    expect(esFechaValida(20261221)).toBe(false);
  });
  it('validarRangoManual avisa de cada error', () => {
    const hoy = '2026-12-21';
    expect(validarRangoManual('2026-02-30', hoy, hoy).ok).toBe(false);
    expect(validarRangoManual('2026-12-01', 'x', hoy).ok).toBe(false);
    expect(validarRangoManual('2026-12-10', '2026-12-01', hoy)).toMatchObject({ ok: false });
    expect(validarRangoManual('2026-12-25', '2026-12-30', hoy)).toMatchObject({ ok: false });
    expect(validarRangoManual('2026-12-10', '2026-12-10', hoy)).toMatchObject({ ok: true, rango: { desde: '2026-12-10', hasta: '2026-12-10' } });
  });
  it('hasta futuro se recorta a hoy sin ser error', () => {
    expect(validarRangoManual('2026-12-01', '2027-06-01', '2026-12-21')).toEqual({ ok: true, rango: { desde: '2026-12-01', hasta: '2026-12-21' }, recortado: true });
  });
});

describe('estado en la URL', () => {
  const hoy = '2026-12-21';
  it('lee presets y fechas a mano', () => {
    expect(seleccionDeConsulta({ r: '90d' }, hoy)).toEqual({ preset: '90d' });
    expect(seleccionDeConsulta({ r: 'todo' }, hoy)).toEqual({ preset: 'todo' });
    expect(seleccionDeConsulta({ desde: '2026-11-01', hasta: '2026-11-30' }, hoy)).toEqual({ preset: 'personalizado', desde: '2026-11-01', hasta: '2026-11-30' });
    expect(seleccionDeConsulta({ desde: '2026-11-01', hasta: '2030-01-01' }, hoy)).toEqual({ preset: 'personalizado', desde: '2026-11-01', hasta: hoy });
  });
  it('un valor inválido equivale a 30 días', () => {
    for (const q of [{}, { r: 'x' }, { r: 'zz' }, { desde: '2026-12-10' }, { desde: '2026-12-10', hasta: '2026-12-01' }, { desde: 'a', hasta: 'b' }, { desde: '2027-01-01', hasta: '2027-02-01' }]) {
      expect(seleccionDeConsulta(q, hoy)).toEqual({ preset: '30d' });
    }
    expect(seleccionDeConsulta({ r: ['90d', '7d'] }, hoy)).toEqual({ preset: '90d' });
  });
  it('ida y vuelta, rango y clave', () => {
    const s = { preset: 'personalizado' as const, desde: '2026-11-01', hasta: '2026-11-30' };
    expect(consultaDeSeleccion(s)).toEqual({ desde: '2026-11-01', hasta: '2026-11-30' });
    expect(consultaDeSeleccion({ preset: '1a' })).toEqual({ r: '1a' });
    expect(rangoDeSeleccion(s, hoy)).toEqual({ desde: '2026-11-01', hasta: '2026-11-30' });
    expect(rangoDeSeleccion({ preset: '7d' }, hoy)).toEqual({ desde: '2026-12-15', hasta: hoy });
    expect(claveRango(s)).toBe('2026-11-01_2026-11-30');
    expect(claveRango({ preset: 'todo' })).toBe('todo');
  });
});

describe('semanas', () => {
  it('lunes y domingo de una fecha', () => {
    expect(lunesDe('2026-12-21')).toBe('2026-12-21'); // lunes
    expect(lunesDe('2026-12-27')).toBe('2026-12-21'); // domingo
    expect(domingoDe('2026-12-23')).toBe('2026-12-27');
    expect(lunesDe('2027-01-01')).toBe('2026-12-28'); // cruza el año
  });
  it('último domingo cerrado: el domingo en curso no cuenta', () => {
    expect(ultimoDomingoCerrado('2026-12-21')).toBe('2026-12-20'); // lunes
    expect(ultimoDomingoCerrado('2026-12-26')).toBe('2026-12-20'); // sábado
    expect(ultimoDomingoCerrado('2026-12-27')).toBe('2026-12-20'); // domingo
    expect(ultimoDomingoCerrado('2026-12-28')).toBe('2026-12-27');
  });
  it('ampliarASemanas redondea a lunes-domingo y recorta a la última semana cerrada', () => {
    const hoy = '2026-12-23'; // miércoles; último domingo cerrado: 20 dic
    expect(ampliarASemanas('2026-11-04', '2026-11-18', hoy)).toEqual({ desde: '2026-11-02', hasta: '2026-11-22', semanas: 3, finRecortado: false, topeAplicado: false });
    expect(ampliarASemanas('2026-11-04', '2026-11-04', hoy)).toEqual({ desde: '2026-11-02', hasta: '2026-11-08', semanas: 1, finRecortado: false, topeAplicado: false });
    expect(ampliarASemanas('2026-12-01', '2026-12-23', hoy)).toEqual({ desde: '2026-11-30', hasta: '2026-12-20', semanas: 3, finRecortado: true, topeAplicado: false });
  });
  it('sin semana cerrada o con fechas malas devuelve null', () => {
    expect(ampliarASemanas('2026-12-21', '2026-12-23', '2026-12-23')).toBeNull();
    expect(ampliarASemanas('2026-12-10', '2026-12-01', '2026-12-23')).toBeNull();
    expect(ampliarASemanas('2026-02-30', '2026-03-01', '2026-12-23')).toBeNull();
  });
  it('ultimasSemanas cuenta hacia atrás desde el último domingo y limita a 156', () => {
    expect(ultimasSemanas(12, '2026-12-21')).toEqual({ desde: '2026-09-28', hasta: '2026-12-20', semanas: 12, finRecortado: false, topeAplicado: false });
    expect(ultimasSemanas(null, '2026-12-21').semanas).toBe(156);
    expect(ultimasSemanas(999, '2026-12-21').semanas).toBe(156);
    expect(diasEntre('2026-09-28', '2026-12-20')).toBe(84);
  });
});

describe('texto y reloj', () => {
  it('fechaLocal usa la fecha del dispositivo, no la UTC', () => {
    expect(fechaLocal(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
    expect(fechaLocal(new Date(2028, 1, 29, 0, 5))).toBe('2028-02-29');
  });
  const HOY = '2026-12-21';
  it('textoRangoFechas: sin año si es el actual', () => {
    expect(textoRangoFechas({ desde: '2026-11-22', hasta: '2026-12-21' }, HOY)).toBe('22 nov – 21 dic · 30 días');
    expect(textoRangoFechas({ desde: '2026-12-21', hasta: '2026-12-21' }, HOY)).toBe('21 dic – 21 dic · 1 día');
    expect(textoRangoFechas({ desde: null, hasta: '2026-12-21' }, HOY)).toBe('Todo el historial · hasta 21 dic');
  });
  it('textoRangoFechas: con año si cruza años o no es el actual', () => {
    expect(textoRangoFechas({ desde: '2026-12-20', hasta: '2027-01-02' }, '2027-01-02')).toBe('20 dic 2026 – 2 ene 2027 · 14 días');
    expect(textoRangoFechas({ desde: '2024-11-01', hasta: '2024-11-30' }, HOY)).toBe('1 nov 2024 – 30 nov 2024 · 30 días');
    expect(textoRangoFechas({ desde: null, hasta: '2025-03-01' }, HOY)).toBe('Todo el historial · hasta 1 mar 2025');
    expect(textoPeriodo('2025-12-29', '2026-01-04', HOY)).toBe('29 dic 2025 – 4 ene 2026');
    expect(textoPeriodo('2026-11-02', '2026-12-13', HOY)).toBe('2 nov – 13 dic');
  });
});

describe('contratos con la API y accesibilidad', () => {
  it('semanasDeValor traduce el selector de Comparar a la API', () => {
    expect(semanasDeValor('4s')).toBe(4);
    expect(semanasDeValor('12s')).toBe(12);
    expect(semanasDeValor('52s')).toBe(52);
    expect(semanasDeValor('todo')).toBeNull();
    expect(semanasDeValor('personalizado')).toBe(12);
    for (const o of OPCIONES_COMPARAR) if (o.valor !== 'todo') expect([4, 12, 52]).toContain(semanasDeValor(o.valor));
  });
  it('el nombre accesible contiene el texto visible (WCAG 2.5.3)', () => {
    for (const o of [...OPCIONES_COMPARAR, ...OPCIONES_ESTADISTICAS]) expect(o.nombre.toLowerCase()).toContain(o.etiqueta.toLowerCase());
  });
  it('fechas anteriores a 2000 no valen (desde la URL tampoco)', () => {
    expect(esFechaValida('1999-12-31')).toBe(false);
    expect(esFechaValida('2000-01-01')).toBe(true);
    expect(esFechaValida('0200-01-01')).toBe(false);
    expect(seleccionDeConsulta({ desde: '0001-01-01', hasta: '2026-12-01' }, '2026-12-21')).toEqual({ preset: '30d' });
  });
  it('validarRangoManual indica el campo con error', () => {
    const hoy = '2026-12-21';
    expect(validarRangoManual('', '2026-12-01', hoy)).toMatchObject({ ok: false, campo: 'desde' });
    expect(validarRangoManual('2026-12-01', '', hoy)).toMatchObject({ ok: false, campo: 'hasta' });
    expect(validarRangoManual('2026-12-10', '2026-12-01', hoy)).toMatchObject({ ok: false, campo: 'desde' });
  });
  it('rango manual de Comparar: tope de 156 semanas conservando el final', () => {
    const r = ampliarASemanas('2015-01-01', '2026-12-01', '2026-12-23')!;
    expect(r.semanas).toBe(156);
    expect(r.topeAplicado).toBe(true);
    expect(r.hasta).toBe('2026-12-06');
    expect(r.desde).toBe(sumarDias('2026-12-06', -(156 * 7 - 1)));
    expect(lunesDe(r.desde)).toBe(r.desde);
    expect(ampliarASemanas('2026-01-01', '2026-06-01', '2026-12-23')!.topeAplicado).toBe(false);
  });
});
