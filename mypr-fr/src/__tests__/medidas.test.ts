import { describe, it, expect } from 'vitest';
import {
  cargaDe, medidaDe, textoSerie, textoCantidad, cantidadDisplay, segundosTexto, marcaDe, unidadMarca, validarSerie, MEDIDA_DEFECTO,
} from '../utils/medidas';

describe('medidas (espejo del servidor)', () => {
  it('por defecto repeticiones con peso y tolera datos antiguos', () => {
    expect(medidaDe(undefined)).toEqual(MEDIDA_DEFECTO);
    expect(medidaDe({ Unitat: 'reps', UsaPes: 1 })).toEqual(MEDIDA_DEFECTO);
    expect(medidaDe({ Unitat: 's', UsaPes: 0 })).toEqual({ unitat: 's', usaPes: false });
  });
  it('carga equivalente: 40 s ≈ 10 reps y 50 m ≈ 10 reps; sin peso no hay carga', () => {
    expect(cargaDe(100, 8)).toBe(800);
    expect(cargaDe(100, 40, { unitat: 's', usaPes: true })).toBe(1000);
    expect(cargaDe(100, 50, { unitat: 'm', usaPes: true })).toBe(1000);
    expect(cargaDe(100, 60, { unitat: 's', usaPes: false })).toBe(0);
  });
  it('textos de cantidad y serie', () => {
    expect(textoCantidad(45, 's')).toBe('45 s');
    expect(textoCantidad(90, 's')).toBe('1:30 min');
    expect(textoSerie(80, 8, MEDIDA_DEFECTO)).toBe('80 kg × 8 reps');
    expect(textoSerie(82.5, 12, MEDIDA_DEFECTO)).toBe('82,5 kg × 12 reps');
    expect(textoSerie(20, 45, { unitat: 's', usaPes: true })).toBe('20 kg × 45 s');
    expect(textoSerie(0, 500, { unitat: 'm', usaPes: false })).toBe('500 m');
    expect(cantidadDisplay(90, 's')).toBe('1:30');
    expect(cantidadDisplay(25, 'm')).toBe('25');
    expect(segundosTexto(125)).toBe('2:05');
    expect(segundosTexto(45)).toBe('45');
  });
  it('marca y unidad del récord', () => {
    expect(marcaDe({ Kg: 100, Reps: 8 }, MEDIDA_DEFECTO)).toBe(100);
    expect(marcaDe({ Kg: 0, Reps: 90 }, { unitat: 's', usaPes: false })).toBe(90);
    expect(unidadMarca(MEDIDA_DEFECTO)).toBe('kg');
    expect(unidadMarca({ unitat: 's', usaPes: false })).toBe('s');
    expect(unidadMarca({ unitat: 'm', usaPes: false })).toBe('m');
  });
  it('validación igual que en el servidor', () => {
    expect(validarSerie(0, 8, MEDIDA_DEFECTO)).toMatch(/mayor que 0/);
    expect(validarSerie(0, 60, { unitat: 's', usaPes: false })).toBeNull();
    expect(validarSerie(0, 7201, { unitat: 's', usaPes: false })).toMatch(/Máximo/);
  });
});

import {
  pasoCantidad, cantidadInicial, mismaMedida, repsContables, marcaDisplay, rotuloMarca, marcaTexto,
  textoRecord, tituloMarca, nombreMarca, marcaDeFila, cargaSerie,
} from '../utils/medidas';

describe('ayudas de interfaz', () => {
  const plancha = { unitat: 's' as const, usaPes: false };
  const trineo = { unitat: 'm' as const, usaPes: true };
  it('pasos y cantidad inicial', () => {
    expect(pasoCantidad('reps')).toBe(1);
    expect(pasoCantidad('s')).toBe(5);
    expect(pasoCantidad('m')).toBe(5);
    expect(cantidadInicial('reps')).toBe(0);
    expect(cantidadInicial('s')).toBeGreaterThan(0);
  });
  it('mismaMedida', () => {
    expect(mismaMedida(plancha, { ...plancha })).toBe(true);
    expect(mismaMedida(plancha, trineo)).toBe(false);
  });
  it('solo cuentan repeticiones de ejercicios en reps', () => {
    expect(repsContables(10, MEDIDA_DEFECTO)).toBe(10);
    expect(repsContables(60, plancha)).toBe(0);
    expect(repsContables(500, trineo)).toBe(0);
  });
  it('marca para display, rótulo y texto', () => {
    expect(marcaDisplay(82.5, MEDIDA_DEFECTO)).toBe('82.5');
    expect(marcaDisplay(80, MEDIDA_DEFECTO)).toBe('80');
    expect(marcaDisplay(90, plancha)).toBe('1:30');
    expect(marcaDisplay(500, { unitat: 'm', usaPes: false })).toBe('500');
    expect(rotuloMarca(MEDIDA_DEFECTO)).toBe('kg');
    expect(rotuloMarca(plancha)).toBe('seg');
    expect(rotuloMarca({ unitat: 'm', usaPes: false })).toBe('m');
    expect(marcaTexto(82.5, MEDIDA_DEFECTO)).toBe('82,5 kg');
    expect(marcaTexto(45, plancha)).toBe('45 s');
    expect(marcaTexto(500, { unitat: 'm', usaPes: false })).toBe('500 m');
  });
  it('texto del récord', () => {
    expect(textoRecord(82.5, 12, MEDIDA_DEFECTO)).toBe('82,5 kg × 12');
    expect(textoRecord(0, 45, plancha)).toBe('45 s'); expect(textoRecord(0, 75, plancha)).toBe('1:15 min');
    expect(textoRecord(0, 500, { unitat: 'm', usaPes: false })).toBe('500 m');
    expect(textoRecord(40, 20, trineo)).toBe('40 kg × 20 m');
    expect(textoRecord(0, 12, { unitat: 'reps', usaPes: false })).toBe('12 reps');
  });
  it('títulos de la gráfica y filas del historial', () => {
    expect(tituloMarca(MEDIDA_DEFECTO)).toBe('Evolución de la marca (kg)');
    expect(tituloMarca(plancha)).toBe('Evolución de la marca (s)');
    expect(nombreMarca(plancha)).toBe('Tiempo máximo');
    expect(marcaDeFila({ Marca: 60, PesoMaximo: 0 })).toBe(60);
    expect(marcaDeFila({ PesoMaximo: 80 })).toBe(80);
    expect(marcaDeFila({})).toBe(0);
  });
  it('carga: la del servidor y, si falta, calculada', () => {
    expect(cargaSerie({ Kg: 10, Reps: 5, Carga: 0 }, plancha)).toBe(0);
    expect(cargaSerie({ Kg: 10, Reps: 5 }, MEDIDA_DEFECTO)).toBe(50);
  });
});
