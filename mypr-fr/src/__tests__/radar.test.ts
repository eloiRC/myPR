import { describe, it, expect } from 'vitest';
import { RADAR, anguloEje, puntoPolar, escalaBonita, puntoValor, puntosValores, anillosRadar, etiquetaEje, polilinea, romboPuntos } from '../utils/radar';

describe('radar: geometría', () => {
  it('el eje 0 apunta arriba y los ejes avanzan en el sentido de las agujas del reloj', () => {
    expect(puntoPolar(0, 100)).toEqual({ x: 170, y: 50 });
    expect(puntoPolar(2, 100)).toEqual({ x: 270, y: 150 }); // derecha
    expect(puntoPolar(4, 100)).toEqual({ x: 170, y: 250 }); // abajo
    expect(puntoPolar(6, 100)).toEqual({ x: 70, y: 150 }); // izquierda
    expect(anguloEje(1)).toBeCloseTo(-Math.PI / 4);
  });

  it('la escala sube al siguiente valor bonito y nunca baja de 1', () => {
    const casos: [number, number][] = [[0, 1], [0.3, 1], [1, 1], [1.01, 2], [3, 4], [4.5, 5], [6, 8], [9, 10], [11, 15], [16, 20], [25, 30], [31, 40], [45, 50], [70, 80], [81, 100], [132, 150], [1234, 1500]];
    for (const [v, e] of casos) expect(escalaBonita(v), String(v)).toBe(e);
    expect(escalaBonita(NaN)).toBe(1);
    expect(escalaBonita(-5)).toBe(1);
  });

  it('con todos los valores en 0 todos los puntos caen en el centro', () => {
    const pts = puntosValores([0, 0, 0, 0, 0, 0, 0, 0], 1);
    expect(pts.every((p) => p.x === RADAR.cx && p.y === RADAR.cy)).toBe(true);
  });

  it('un valor igual al máximo llega al borde y uno mayor se recorta', () => {
    expect(puntoValor(0, 10, 10)).toEqual({ x: 170, y: 50 });
    expect(puntoValor(0, 99, 10)).toEqual({ x: 170, y: 50 });
    expect(puntoValor(0, -3, 10)).toEqual({ x: 170, y: 150 });
    expect(puntoValor(0, Number.NaN, 10)).toEqual({ x: 170, y: 150 });
  });

  it('valores iguales dan polígonos idénticos; muy dispares, escala común', () => {
    const a = polilinea(puntosValores([4, 8, 2, 6, 3, 1, 5, 7], 8));
    expect(polilinea(puntosValores([4, 8, 2, 6, 3, 1, 5, 7], 8))).toBe(a);
    const max = escalaBonita(Math.max(300, 2));
    expect(max).toBe(300);
    expect(puntoValor(0, 2, max).y).toBeGreaterThan(puntoValor(0, 300, max).y);
  });

  it('hay cuatro anillos con el último en el máximo', () => {
    const a = anillosRadar(20);
    expect(a).toHaveLength(4);
    expect(a.map((x) => x.valor)).toEqual([5, 10, 15, 20]);
    expect(a[3].puntos.split(' ')).toHaveLength(8);
  });

  it('las etiquetas se anclan según el lado', () => {
    expect(etiquetaEje(0).ancla).toBe('middle');
    expect(etiquetaEje(1).ancla).toBe('start');
    expect(etiquetaEje(2).ancla).toBe('start');
    expect(etiquetaEje(4).ancla).toBe('middle');
    expect(etiquetaEje(6).ancla).toBe('end');
    expect(etiquetaEje(7).ancla).toBe('end');
  });

  it('el rombo tiene cuatro vértices', () => {
    expect(romboPuntos({ x: 10, y: 10 }, 4)).toBe('10,6 14,10 10,14 6,10');
  });
});
