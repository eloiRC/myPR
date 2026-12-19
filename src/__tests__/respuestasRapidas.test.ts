import { describe, it, expect } from 'vitest';
import { respuestasRapidasRespaldo, RESPUESTAS_RAPIDAS_RESPALDO } from '../chatJobs';

describe('respuestasRapidasRespaldo', () => {
  it('ofrece botones tras una pregunta de confirmación sin botones del modelo', () => {
    expect(respuestasRapidasRespaldo('Plan…\n\n¿Lo añado tal cual o ajusto algo?')).toEqual(RESPUESTAS_RAPIDAS_RESPALDO);
  });
  it('respeta los botones del modelo', () => {
    expect(respuestasRapidasRespaldo('¿Lo añado?', ['Sí'])).toEqual(['Sí']);
  });
  it('no inventa botones si no es una confirmación', () => {
    expect(respuestasRapidasRespaldo('Hecho.')).toBeUndefined();
    expect(respuestasRapidasRespaldo('¿Cuántos días entrenas?')).toBeUndefined();
  });
  it('solo mira el último párrafo', () => {
    expect(respuestasRapidasRespaldo('¿Lo añado?\n\nListo, así queda.')).toBeUndefined();
  });
});
