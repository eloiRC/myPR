import { describe, it, expect } from 'vitest';
import { duracionSesion, registrarMarca, leerMarcas, borrarMarcas, trasladarMarcas, restaurarMarcas } from '../utils/tiempoSesion';

function almacenFalso(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, v); },
    removeItem: (k: string) => { m.delete(k); },
    clear: () => m.clear(),
    key: () => null,
    get length() { return m.size; },
  } as Storage;
}

describe('tiempo de sesión (última marca − primera marca)', () => {
  it('sin series hechas o sin marcas no hay duración', () => {
    expect(duracionSesion({ primera: 100, ultima: 200 }, 0)).toBeNull();
    expect(duracionSesion(null, 2)).toBeNull();
  });

  it('siempre última − primera: no sigue corriendo, haya o no series pendientes', () => {
    expect(duracionSesion({ primera: 1000, ultima: 1900 }, 5)).toBe(900);
    expect(duracionSesion({ primera: 1000, ultima: 1900 }, 19)).toBe(900);
  });

  it('registrar marcas fija la primera y mueve los extremos', () => {
    const s = almacenFalso();
    expect(registrarMarca(7, 1000, s)).toEqual({ primera: 1000, ultima: 1000 });
    expect(registrarMarca(7, 1500, s)).toEqual({ primera: 1000, ultima: 1500 });
    expect(registrarMarca(7, 900, s)).toEqual({ primera: 900, ultima: 1500 }); // orden nativa con su hora real
    expect(leerMarcas(8, s)).toBeNull();
  });

  it('una marca a más de 6 h de las guardadas (serie olvidada al día siguiente) no estira el tiempo', () => {
    const s = almacenFalso();
    registrarMarca(7, 1000, s);
    registrarMarca(7, 2000, s);
    expect(registrarMarca(7, 2000 + 20 * 3600, s)).toEqual({ primera: 1000, ultima: 2000 });
  });

  it('un entreno local que se resuelve lleva sus marcas al id real, fusionadas', () => {
    const s = almacenFalso();
    registrarMarca(-3, 1000, s); registrarMarca(-3, 1600, s);
    registrarMarca(55, 1700, s);
    expect(trasladarMarcas(-3, 55, s)).toEqual({ primera: 1000, ultima: 1700 });
    expect(leerMarcas(-3, s)).toBeNull();
    expect(leerMarcas(55, s)).toEqual({ primera: 1000, ultima: 1700 });
  });

  it('restaurar, borrar y datos corruptos', () => {
    const s = almacenFalso();
    registrarMarca(7, 1000, s);
    const previas = leerMarcas(7, s);
    registrarMarca(7, 1300, s);
    restaurarMarcas(7, previas, s);
    expect(leerMarcas(7, s)).toEqual({ primera: 1000, ultima: 1000 });
    restaurarMarcas(7, null, s);
    expect(leerMarcas(7, s)).toBeNull();
    registrarMarca(7, 1000, s);
    borrarMarcas(7, s);
    expect(leerMarcas(7, s)).toBeNull();
    s.setItem('mypr_entreno_marcas:9', '{no json');
    expect(leerMarcas(9, s)).toBeNull();
  });
});
