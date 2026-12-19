import { describe, it, expect } from 'vitest';
import { usoEsteMes, formatoTokens, formatoEur, formatoUsd, textoConsultas, mesActual, type ConsumoCoach } from '../utils/consumoCoach';

const AHORA = new Date('2026-12-16T12:00:00Z');
const consumo: ConsumoCoach = {
  meses: [{ mes: '2026-12', consultas: 3, tokens: 1500, costeUsd: 1, costeEur: 0.86, modelos: [] }],
  total: { consultas: 5, tokens: 9000, costeUsd: 2, costeEur: 1.72 },
};

describe('consumoCoach', () => {
  it('mes actual UTC y cifras de este mes', () => {
    expect(mesActual(AHORA)).toBe('2026-12');
    expect(usoEsteMes(consumo, AHORA).consultas).toBe(3);
  });
  it('sin consultas este mes: ceros', () => {
    expect(usoEsteMes({ meses: [], total: consumo.total }, AHORA)).toEqual({ consultas: 0, tokens: 0, costeUsd: 0, costeEur: 0 });
  });
  it('formatea tokens, euros y dólares con coma decimal', () => {
    expect(formatoTokens(1_250_000)).toBe('1,3 M');
    expect(formatoTokens(1500)).toMatch(/^1\D?500$/);
    expect(formatoEur(1.724)).toBe('1,72 €');
    expect(formatoEur(0.001)).toBe('< 0,01 €');
    expect(formatoEur(0)).toBe('0,00 €');
    expect(formatoUsd(2)).toBe('2,00 $');
  });
  it('plural de consultas', () => {
    expect(textoConsultas(1)).toBe('1 consulta');
    expect(textoConsultas(0)).toBe('0 consultas');
  });
});
