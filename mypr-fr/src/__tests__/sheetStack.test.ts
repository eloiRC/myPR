import { describe, it, expect, beforeEach } from 'vitest';
import { abrirHoja, cerrarHoja, esHojaSuperior, hojasAbiertas, _vaciarPila } from '../utils/sheetStack';

describe('pila de hojas', () => {
  beforeEach(() => _vaciarPila());

  it('solo la última hoja abierta es la superior', () => {
    const a = abrirHoja();
    const b = abrirHoja();
    expect(esHojaSuperior(a)).toBe(false);
    expect(esHojaSuperior(b)).toBe(true);
    expect(hojasAbiertas()).toBe(2);
  });

  it('cerrar la superior no deja el scroll libre mientras queda otra abierta', () => {
    const a = abrirHoja();
    const b = abrirHoja();
    expect(cerrarHoja(b)).toBe(1);
    expect(esHojaSuperior(a)).toBe(true);
    expect(cerrarHoja(a)).toBe(0);
  });

  it('cerrar una hoja de debajo mantiene la superior', () => {
    const a = abrirHoja();
    const b = abrirHoja();
    expect(cerrarHoja(a)).toBe(1);
    expect(esHojaSuperior(b)).toBe(true);
  });

  it('cerrar dos veces la misma hoja es inocuo', () => {
    const a = abrirHoja();
    const b = abrirHoja();
    cerrarHoja(a);
    expect(cerrarHoja(a)).toBe(1);
    expect(esHojaSuperior(b)).toBe(true);
  });

  it('sin hojas nadie es la superior', () => {
    const a = abrirHoja();
    cerrarHoja(a);
    expect(esHojaSuperior(a)).toBe(false);
    expect(hojasAbiertas()).toBe(0);
  });
});
