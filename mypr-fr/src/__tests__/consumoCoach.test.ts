import { describe, it, expect } from 'vitest';
import { usoEsteMes, formatoTokens, formatoEur, formatoUsd, textoConsultas, mesActual, etiquetaCoste, notaCoste, type ConsumoCoach } from '../utils/consumoCoach';

const AHORA = new Date('2026-12-16T12:00:00Z');
const consumo: ConsumoCoach = {
  meses: [{ mes: '2026-12', consultas: 3, tokens: 1500, costeUsd: 1, costeEur: 0.86, modelos: [{ modelId: 'a', consultas: 3, tokens: 1500, costeUsd: 1, costeEur: 0.86, costeReal: true }], costeReal: true }],
  total: { consultas: 5, tokens: 9000, costeUsd: 2, costeEur: 1.72, costeReal: true },
};

describe('consumoCoach', () => {
  it('mes actual UTC y cifras de este mes', () => {
    expect(mesActual(AHORA)).toBe('2026-12');
    expect(usoEsteMes(consumo, AHORA).consultas).toBe(3);
  });
  it('sin consultas este mes: ceros', () => {
    expect(usoEsteMes({ meses: [], total: consumo.total }, AHORA)).toEqual({ consultas: 0, tokens: 0, costeUsd: 0, costeEur: 0, costeReal: false });
  });
  it('formatea tokens, euros y dÃ³lares con coma decimal', () => {
    expect(formatoTokens(1_250_000)).toBe('1,3 M');
    expect(formatoTokens(1500)).toMatch(/^1\D?500$/);
    expect(formatoEur(1.724)).toBe('1,72 â‚¬');
    expect(formatoEur(0.001)).toBe('< 0,01 â‚¬');
    expect(formatoEur(0)).toBe('0,00 â‚¬');
    expect(formatoUsd(2)).toBe('2,00 $');
  });
  it('plural de consultas', () => {
    expect(textoConsultas(1)).toBe('1 consulta');
    expect(textoConsultas(0)).toBe('0 consultas');
  });
  it('etiqueta y nota: real, mixto o estimado', () => {
    expect(etiquetaCoste(true)).toBe('real');
    expect(etiquetaCoste(false)).toBe('estimado');
    expect(notaCoste(consumo)).toMatch(/real facturado/);
    const m = { ...consumo.meses[0].modelos[0], costeReal: false };
    expect(notaCoste({ ...consumo, meses: [{ ...consumo.meses[0], modelos: [consumo.meses[0].modelos[0], m] }] })).toMatch(/Mezcla/);
    expect(notaCoste({ ...consumo, meses: [{ ...consumo.meses[0], modelos: [m] }] })).toMatch(/EstimaciÃ³n/);
  });
});
