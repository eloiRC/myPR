import { describe, it, expect } from 'vitest';
import { anuncioRespuesta, ANUNCIO_ESCRIBIENDO } from '../utils/chatHelpers';

describe('anuncioRespuesta', () => {
  it('anuncia el texto sin marcas de Markdown', () => {
    expect(anuncioRespuesta('**Hoy** toca `pierna`.')).toBe('Respuesta del entrenador: Hoy toca pierna.');
  });
  it('sin texto dice que la respuesta está lista', () => {
    expect(anuncioRespuesta('')).toBe('Respuesta lista');
    expect(anuncioRespuesta(undefined)).toBe('Respuesta lista');
  });
  it('los errores se anuncian tal cual', () => {
    expect(anuncioRespuesta('Se perdió la conexión.', true)).toBe('Se perdió la conexión.');
  });
  it('recorta las respuestas largas sin cortar palabras', () => {
    const largo = 'palabra '.repeat(100);
    const r = anuncioRespuesta(largo);
    expect(r.length).toBeLessThan(320);
    expect(r.endsWith('…')).toBe(true);
    expect(r).not.toMatch(/palabr…$/);
  });
  it('el aviso de inicio es fijo', () => {
    expect(ANUNCIO_ESCRIBIENDO).toBe('Entrenador escribiendo…');
  });
});
