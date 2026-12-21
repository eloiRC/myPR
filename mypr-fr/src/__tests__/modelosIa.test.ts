import { describe, it, expect } from 'vitest';
import { agruparModelos, resumenModelo, textoOpcion, velocidad, type ModeloIa } from '../utils/modelosIa';

const m = (o: Partial<ModeloIa>): ModeloIa => ({ id: 'x', label: 'X', group: 'G', inputPrice: 1, outputPrice: 2, note: null, available: true, ttftMs: null, tokPerSec: null, samples: 0, ...o });

describe('modelosIa', () => {
  it('textoOpcion muestra el precio y marca los no disponibles', () => {
    expect(textoOpcion(m({ label: 'Haiku', inputPrice: 0.1, outputPrice: 0.5 }))).toBe('Haiku · 0,1 / 0,5 $/M');
    expect(textoOpcion(m({ available: false }))).toContain('(no disponible)');
  });
  it('velocidad: sin muestras y con muestras', () => {
    expect(velocidad(m({}))).toBe('sin medir aún');
    expect(velocidad(m({ samples: 3, ttftMs: 1500, tokPerSec: 80 }))).toBe('1,5 s al primer texto · 80 tok/s');
  });
  it('resumenModelo incluye grupo, nota y velocidad, o la falta de clave', () => {
    expect(resumenModelo(m({ group: 'DeepSeek', note: 'Adaptativo', samples: 1, tokPerSec: 50 }))).toBe('DeepSeek · Adaptativo · 50 tok/s');
    expect(resumenModelo(m({ available: false, note: 'Adaptativo' }))).toContain('falta la clave del proveedor');
  });
  it('agruparModelos agrupa por proveedor y ordena por coste', () => {
    const g = agruparModelos([m({ id: 'a', group: 'A', inputPrice: 2 }), m({ id: 'b', group: 'B' }), m({ id: 'c', group: 'A', inputPrice: 1 })]);
    expect(g.map(x => x.group)).toEqual(['A', 'B']);
    expect(g[0].modelos.map(x => x.id)).toEqual(['c', 'a']);
  });
});
