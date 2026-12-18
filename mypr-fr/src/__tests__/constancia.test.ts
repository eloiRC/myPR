import { describe, it, expect, beforeEach } from 'vitest';
import {
  nivelDeSeries, construirCalendario, construirSemana, etiquetaCelda, etiquetaRacha, diasEntrenados, segmentosEncendidos,
  lunesDe, diaSemanaLunes, diaCorto, leerModoCalendario, guardarModoCalendario, CLAVE_MODO_CALENDARIO, celdaDe,
} from '../utils/constancia';

const HOY = '2026-12-16'; // miércoles

describe('nivelDeSeries', () => {
  it('umbrales 0 / 1 / 7 / 13 / 19', () => {
    const casos: [number, number][] = [[0, 0], [1, 1], [6, 1], [7, 2], [12, 2], [13, 3], [18, 3], [19, 4], [60, 4]];
    for (const [s, n] of casos) expect(nivelDeSeries(s)).toBe(n);
  });
});

describe('semana y calendario', () => {
  it('el lunes es el primer día', () => {
    expect(diaSemanaLunes('2026-12-14')).toBe(0);
    expect(diaSemanaLunes('2026-12-20')).toBe(6);
    expect(lunesDe('2026-12-20')).toBe('2026-12-14');
    expect(lunesDe('2026-12-14')).toBe('2026-12-14');
  });

  it('calendario: 84 celdas, empieza en lunes 11 semanas antes y termina en el domingo de esta semana', () => {
    const c = construirCalendario({ hoy: HOY, dias: [] });
    expect(c).toHaveLength(84);
    expect(c[0].fecha).toBe('2026-09-28');
    expect(c[0].fila).toBe(0);
    expect(c[83].fecha).toBe('2026-12-20');
    expect(c[83].fila).toBe(6);
    expect(c[83].col).toBe(11);
    // índice = columna * 7 + fila
    expect(c[7 * 5 + 2].fecha).toBe('2026-11-04');
  });

  it('marca hoy y futuros y vuelca los datos', () => {
    const c = construirCalendario({ hoy: HOY, dias: [{ fecha: '2026-12-15', entrenos: 2, series: 14, cargaTotal: 9000 }] });
    expect(c.filter((x) => x.hoy).map((x) => x.fecha)).toEqual([HOY]);
    expect(c.filter((x) => x.futuro).map((x) => x.fecha)).toEqual(['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
    const d = c.find((x) => x.fecha === '2026-12-15')!;
    expect([d.entrenos, d.series, d.nivel]).toEqual([2, 14, 3]);
  });

  it('hoy en domingo: la semana termina hoy y no hay futuros', () => {
    const c = construirCalendario({ hoy: '2026-12-20', dias: [] });
    expect(c[83].fecha).toBe('2026-12-20');
    expect(c.some((x) => x.futuro)).toBe(false);
  });

  it('hoy en lunes: solo hoy es no futuro de la última columna', () => {
    const c = construirCalendario({ hoy: '2026-12-14', dias: [] });
    expect(c.slice(77).filter((x) => !x.futuro).map((x) => x.fecha)).toEqual(['2026-12-14']);
  });

  it('cruza el año', () => {
    const c = construirCalendario({ hoy: '2027-01-03', dias: [] });
    expect(c[0].fecha).toBe('2026-10-12');
    expect(c[83].fecha).toBe('2027-01-03');
  });

  it('tira semanal: lunes a domingo de la semana actual', () => {
    const s = construirSemana({ hoy: HOY, dias: [{ fecha: '2026-12-14', entrenos: 1, series: 20, cargaTotal: 1 }, { fecha: '2026-12-13', entrenos: 1, series: 5, cargaTotal: 1 }] });
    expect(s.map((x) => x.fecha)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
    expect(s[0].nivel).toBe(4);
    expect(s[2].hoy).toBe(true);
    expect(s.map((x) => x.futuro)).toEqual([false, false, false, true, true, true, true]);
  });

  it('días entrenados y transcurridos', () => {
    const c = construirCalendario({ hoy: HOY, dias: [{ fecha: HOY, entrenos: 1, series: 3, cargaTotal: 1 }, { fecha: '2026-10-01', entrenos: 1, series: 3, cargaTotal: 1 }] });
    expect(diasEntrenados(c)).toEqual({ entrenados: 2, transcurridos: 80 });
  });
});

describe('etiquetas', () => {
  it('celda con series, plural y nivel', () => {
    expect(etiquetaCelda(celdaDe('2026-03-12', HOY, { fecha: '2026-03-12', entrenos: 1, series: 3, cargaTotal: 1 }))).toBe('jue 12 mar: 3 series, nivel 1');
    expect(etiquetaCelda(celdaDe('2026-12-15', HOY, { fecha: '2026-12-15', entrenos: 2, series: 14, cargaTotal: 1 }))).toBe('mar 15 dic: 2 entrenos, 14 series, nivel 3');
    expect(etiquetaCelda(celdaDe('2026-12-15', HOY, { fecha: '2026-12-15', entrenos: 1, series: 1, cargaTotal: 1 }))).toContain('1 serie,');
  });
  it('sin entreno, hoy y futuro', () => {
    expect(etiquetaCelda(celdaDe('2026-12-10', HOY))).toBe('jue 10 dic: sin entreno, nivel 0');
    expect(etiquetaCelda(celdaDe(HOY, HOY))).toBe('mié 16 dic (hoy): sin entreno, nivel 0');
    expect(etiquetaCelda(celdaDe('2026-12-18', HOY))).toBe('vie 18 dic: aún no');
  });
  it('racha en singular y plural', () => {
    expect(etiquetaRacha(1)).toBe('1 semana');
    expect(etiquetaRacha(0)).toBe('0 semanas');
    expect(etiquetaRacha(6)).toBe('6 semanas');
  });
  it('día corto', () => { expect(diaCorto('2026-12-16')).toBe('mié 16 dic'); });
});

describe('barras LED', () => {
  it('segmentos proporcionales, mínimo uno', () => {
    expect(segmentosEncendidos(27, 27)).toBe(24);
    expect(segmentosEncendidos(14, 28)).toBe(12);
    expect(segmentosEncendidos(1, 100)).toBe(1);
    expect(segmentosEncendidos(0, 10)).toBe(0);
    expect(segmentosEncendidos(5, 0)).toBe(0);
  });
});

describe('modo del calendario', () => {
  beforeEach(() => localStorage.clear());
  it('por defecto detallada; se guarda y se lee', () => {
    expect(leerModoCalendario()).toBe('detallada');
    guardarModoCalendario('color');
    expect(localStorage.getItem(CLAVE_MODO_CALENDARIO)).toBe('color');
    expect(leerModoCalendario()).toBe('color');
    localStorage.setItem(CLAVE_MODO_CALENDARIO, 'basura');
    expect(leerModoCalendario()).toBe('detallada');
  });
});
