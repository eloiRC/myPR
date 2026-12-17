import { describe, it, expect } from 'vitest';
import { tituloDocumento } from '../utils/titulo';

describe('tituloDocumento', () => {
  it('añade el nombre de la app al título de la ruta', () => {
    expect(tituloDocumento('Entrenos')).toBe('Entrenos · MyPR');
  });
  it('recorta espacios', () => {
    expect(tituloDocumento('  Perfil ')).toBe('Perfil · MyPR');
  });
  it('sin título válido usa solo el nombre de la app', () => {
    expect(tituloDocumento(undefined)).toBe('MyPR');
    expect(tituloDocumento('')).toBe('MyPR');
    expect(tituloDocumento('   ')).toBe('MyPR');
    expect(tituloDocumento(42)).toBe('MyPR');
  });
});
