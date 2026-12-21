import { describe, it, expect } from 'vitest';
import { admiteRirUnitat } from '../composables/useRir';

describe('RIR según la unidad del ejercicio', () => {
  it('solo se pregunta en repeticiones; en segundos y metros no', () => {
    expect(admiteRirUnitat('reps')).toBe(true);
    expect(admiteRirUnitat('s')).toBe(false);
    expect(admiteRirUnitat('m')).toBe(false);
    expect(admiteRirUnitat(undefined)).toBe(true);
  });
});
