import { describe, it, expect } from 'vitest';
import {
  nivelDeSeries, etiquetaCelda, etiquetaRacha, diasEntrenados, segmentosEncendidos,
  lunesDe, diaSemanaLunes, diaCorto, celdaDe,
  ultimosDias, totalesCeldas, ultimoDiaEntrenado, formatoToneladas, sumarDias,
  ventanaSinInfo, totalesVentanaAnterior, fechaLista, fechaFilaEntreno, nombreMes, textoUltimoEntreno, textoComparar,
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

  it('días entrenados y transcurridos', () => {
    const c = ultimosDias([{ fecha: HOY, entrenos: 1, series: 3, cargaTotal: 1 }, { fecha: '2026-12-12', entrenos: 1, series: 3, cargaTotal: 1 }], HOY);
    expect(diasEntrenados(c)).toEqual({ entrenados: 2, transcurridos: 7 });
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

describe('ultimosDias (portada: últimos 7 días)', () => {
  const dias = [
    { fecha: '2026-12-14', entrenos: 1, series: 14, cargaTotal: 5000 },
    { fecha: '2026-12-16', entrenos: 2, series: 20, cargaTotal: 8400 },
    { fecha: '2026-12-09', entrenos: 1, series: 9, cargaTotal: 999 }, // fuera de la ventana
  ];

  it('siete días que terminan en hoy, del más antiguo al más reciente', () => {
    const c = ultimosDias(dias, '2026-12-16');
    expect(c).toHaveLength(7);
    expect(c[0].fecha).toBe('2026-12-10');
    expect(c[6].fecha).toBe('2026-12-16');
    expect(c[6].hoy).toBe(true);
    expect(c.filter((x) => x.hoy)).toHaveLength(1);
    expect(c.some((x) => x.futuro)).toBe(false);
  });

  it('hoy queda a la derecha cualquier día de la semana', () => {
    for (let i = 0; i < 7; i++) {
      const hoy = sumarDias('2026-12-14', i); // lunes a domingo
      const c = ultimosDias([], hoy);
      expect(c[6].fecha).toBe(hoy);
      expect(c[6].hoy).toBe(true);
      expect(diaSemanaLunes(c[6].fecha)).toBe(i);
    }
  });

  it('cruza el cambio de mes y de año', () => {
    const c = ultimosDias([], '2027-01-02');
    expect(c[0].fecha).toBe('2026-12-27');
  });

  it('instantánea de hace 3 días: la ventana avanza a hoy y los días sin información quedan apagados', () => {
    const c = ultimosDias(dias, '2026-12-19', 7, '2026-12-16');
    expect(c.map((x) => x.fecha)[0]).toBe('2026-12-13');
    expect(c[6].fecha).toBe('2026-12-19');
    expect(c.filter((x) => x.sinDatos).map((x) => x.fecha)).toEqual(['2026-12-17', '2026-12-18', '2026-12-19']);
    expect(etiquetaCelda(c[6])).toBe('sáb 19 dic (hoy): sin datos');
    expect(totalesCeldas(c).sesiones).toBe(3);
  });

  it('totales: sesiones, series y volumen en toneladas', () => {
    const t = totalesCeldas(ultimosDias(dias, '2026-12-16'));
    expect(t).toEqual({ sesiones: 3, series: 34, volumenT: 13.4 });
    expect(formatoToneladas(t.volumenT)).toBe('13,4');
    expect(formatoToneladas(0)).toBe('0,0');
  });

  it('último día entrenado', () => {
    expect(ultimoDiaEntrenado(dias, '2026-12-16')).toBe('2026-12-16');
    expect(ultimoDiaEntrenado(dias, '2026-12-15')).toBe('2026-12-14');
    expect(ultimoDiaEntrenado([], '2026-12-16')).toBeNull();
  });
});

describe('portada: instantáneas antiguas y textos', () => {
  const dias = [{ fecha: '2026-12-16', entrenos: 1, series: 10, cargaTotal: 1000 }];

  it('desfase de 6 días: aún hay un día con información; de 7, ninguno', () => {
    expect(ventanaSinInfo(ultimosDias(dias, '2026-12-22', 7, '2026-12-16'))).toBe(false);
    expect(ventanaSinInfo(ultimosDias(dias, '2026-12-23', 7, '2026-12-16'))).toBe(true);
    expect(ventanaSinInfo(ultimosDias(dias, '2026-12-30', 7, '2026-12-16'))).toBe(true);
    expect(ventanaSinInfo([])).toBe(false);
  });

  it('cambio de año: las siete fechas son consecutivas', () => {
    expect(ultimosDias([], '2027-01-03').map((c) => c.fecha)).toEqual(
      ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
  });

  it('año bisiesto: pasa por el 29 de febrero', () => {
    expect(ultimosDias([], '2028-03-02').map((c) => c.fecha)).toEqual(
      ['2028-02-25', '2028-02-26', '2028-02-27', '2028-02-28', '2028-02-29', '2028-03-01', '2028-03-02']);
  });


  it('último entreno: siempre un texto cierto', () => {
    expect(textoUltimoEntreno('2026-12-04')).toBe('Último entreno: vie 4 dic');
    expect(textoUltimoEntreno(null)).toBe('Sin entrenos en las últimas 12 semanas');
  });

  it('texto de la tarjeta Comparar', () => {
    expect(textoComparar({ activas: 0, porConfirmar: 0 })).toBe('Tus semanas frente a las de otra persona');
    expect(textoComparar({ activas: 1, porConfirmar: 0, apodo: 'Marta' })).toBe('Con Marta');
    expect(textoComparar({ activas: 1, porConfirmar: 0, apodo: ' ' })).toBe('Con 1 persona');
    expect(textoComparar({ activas: 3, porConfirmar: 0, apodo: 'Marta' })).toBe('Con 3 personas');
    expect(textoComparar({ activas: 1, porConfirmar: 1, apodo: 'Marta' })).toBe('Marta ha usado tu código');
    expect(textoComparar({ activas: 0, porConfirmar: 1 })).toBe('Una persona ha usado tu código');
  });
});

describe('portada: ventana anterior y fechas', () => {
  const dias = [
    { fecha: '2026-12-02', entrenos: 1, series: 99, cargaTotal: 9999 }, // dos ventanas atrás
    { fecha: '2026-12-03', entrenos: 1, series: 10, cargaTotal: 4000 }, // primer día de la anterior
    { fecha: '2026-12-09', entrenos: 2, series: 12, cargaTotal: 5000 }, // último día de la anterior
    { fecha: '2026-12-10', entrenos: 1, series: 7, cargaTotal: 1000 },  // ya es la actual
  ];

  it('suma los 7 días anteriores a la ventana actual', () => {
    expect(totalesVentanaAnterior(dias, '2026-12-16', '2026-09-28')).toEqual({ sesiones: 3, series: 22, volumenT: 9 });
  });

  it('tramo cubierto y sin entrenos: es un 0 real', () => {
    expect(totalesVentanaAnterior([], '2026-12-16', '2026-12-03')).toEqual({ sesiones: 0, series: 0, volumenT: 0 });
  });

  it('tramo que se sale de los datos, por delante o por detrás: null', () => {
    expect(totalesVentanaAnterior(dias, '2026-12-16', '2026-12-04')).toBeNull();
    expect(totalesVentanaAnterior(dias, '2026-12-16', '')).toBeNull();
    // La instantánea del día 9 puede tener ese día a medias; la del 10 ya lo cubre entero
    expect(totalesVentanaAnterior(dias, '2026-12-16', '2026-09-28', '2026-12-09')).toBeNull();
    expect(totalesVentanaAnterior(dias, '2026-12-16', '2026-09-28', '2026-12-10')).not.toBeNull();
    expect(totalesVentanaAnterior(dias, '2026-12-16', '2026-09-28', '2026-12-08')).toBeNull();
  });

  it('fecha de la lista: con año solo si no es el actual', () => {
    expect(fechaLista('2026-12-21', '2026-12-22')).toBe('lun 21 dic');
    expect(fechaLista('2025-12-21', '2026-12-22')).toBe('dom 21 dic 2025');
  });

  it('fecha de una fila: segundos epoch; sin fecha o fuera de rango, «-»', () => {
    const mediodia = new Date(2026, 11, 21, 12).getTime() / 1000;
    expect(fechaFilaEntreno(mediodia, '2026-12-22')).toBe('lun 21 dic');
    for (const v of [0, null, undefined, NaN, 1e20]) expect(fechaFilaEntreno(v, '2026-12-22')).toBe('-');
  });

  it('nombre del mes', () => {
    expect(nombreMes('2026-12-22')).toBe('Diciembre');
  });
});
