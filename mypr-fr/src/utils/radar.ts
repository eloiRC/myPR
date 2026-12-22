// Geometría pura del radar de zonas de Comparar (docs/DISENO-estadisticas-comparar.md §4.8). Sin DOM ni reloj.
// viewBox 0 0 340 300, centro (170, 150), radio 100. Eje i en el ángulo -90° + 45°·i (sentido de las agujas del reloj).

export const RADAR = { ancho: 340, alto: 300, cx: 170, cy: 150, radio: 100, radioEtiqueta: 118, ejes: 8, anillos: 4 } as const;

export interface Punto { x: number; y: number }

/** Ángulo (rad) del eje i: arriba y en el sentido de las agujas del reloj */
export const anguloEje = (i: number, ejes: number = RADAR.ejes): number => (-90 + (360 / ejes) * i) * (Math.PI / 180);

/** Redondeo a 2 decimales: evita coordenadas con ruido (6.123e-15) en el SVG */
const r2 = (n: number): number => Math.round(n * 100) / 100;

/** Punto del eje i a una distancia `radio` del centro */
export function puntoPolar(i: number, radio: number, ejes: number = RADAR.ejes): Punto {
  const a = anguloEje(i, ejes);
  return { x: r2(RADAR.cx + radio * Math.cos(a)), y: r2(RADAR.cy + radio * Math.sin(a)) };
}

/** Siguiente valor «bonito» (1, 2, 4, 5, 8, 10, 15, 20, 30, 40, 50, 60, 80, 100, 150…) igual o mayor que el dado. Nunca menos de 1. */
export function escalaBonita(valorMax: number): number {
  if (!Number.isFinite(valorMax) || valorMax <= 1) return 1;
  for (let p = 1; p <= 1e9; p *= 10) {
    const pasos = p < 10 ? [1, 2, 4, 5, 8] : [1, 1.5, 2, 3, 4, 5, 6, 8];
    for (const m of pasos) if (m * p >= valorMax) return m * p;
  }
  return Math.ceil(valorMax);
}

/** Punto de un valor en el eje i con escala lineal desde 0 (se recorta a [0, max]) */
export function puntoValor(i: number, valor: number, max: number, ejes: number = RADAR.ejes): Punto {
  const f = max > 0 && Number.isFinite(valor) ? Math.min(Math.max(valor / max, 0), 1) : 0;
  return puntoPolar(i, RADAR.radio * f, ejes);
}

/** Puntos de la persona, uno por eje */
export const puntosValores = (valores: readonly number[], max: number): Punto[] => valores.map((v, i) => puntoValor(i, v, max, valores.length));

/** Lista `x,y x,y…` para `<polygon points>` */
export const polilinea = (pts: readonly Punto[]): string => pts.map((p) => `${p.x},${p.y}`).join(' ');

/** Anillos concéntricos: `anillos` polígonos de 8 vértices al 25, 50, 75 y 100 % de la escala */
export function anillosRadar(max: number, anillos: number = RADAR.anillos, ejes: number = RADAR.ejes): { valor: number; puntos: string }[] {
  return Array.from({ length: anillos }, (_, k) => {
    const f = (k + 1) / anillos;
    const pts = Array.from({ length: ejes }, (_, i) => puntoPolar(i, RADAR.radio * f, ejes));
    return { valor: max * f, puntos: polilinea(pts) };
  });
}

export interface EtiquetaEje { x: number; y: number; ancla: 'start' | 'middle' | 'end'; /** Desplazamiento vertical (em) para que arriba no pise el anillo y abajo no se corte */ dy: number }

/** Etiqueta del eje i a radio 118, anclada según el lado del dibujo */
export function etiquetaEje(i: number, ejes: number = RADAR.ejes): EtiquetaEje {
  const p = puntoPolar(i, RADAR.radioEtiqueta, ejes);
  const cos = Math.cos(anguloEje(i, ejes));
  const sin = Math.sin(anguloEje(i, ejes));
  const ancla = Math.abs(cos) < 0.2 ? 'middle' : cos > 0 ? 'start' : 'end';
  const dy = sin < -0.8 ? -0.2 : sin > 0.8 ? 0.9 : 0.35;
  return { ...p, ancla, dy };
}

/** Rombo (◆) de radio `r` centrado en el punto, para `<polygon points>` */
export const romboPuntos = (p: Punto, r: number): string => `${p.x},${r2(p.y - r)} ${r2(p.x + r)},${p.y} ${p.x},${r2(p.y + r)} ${r2(p.x - r)},${p.y}`;
