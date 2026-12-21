// Utilidades del selector de modelos de IA del entrenador (desplegables del perfil).

export interface ModeloIa {
  id: string;
  label: string;
  group: string;
  inputPrice: number;
  outputPrice: number;
  note: string | null;
  available: boolean;
  ttftMs: number | null;
  tokPerSec: number | null;
  samples: number;
}

/** Valor del desplegable del plan para «Automático» (el servidor lo guarda como NULL) */
export const PLAN_AUTO = 'auto';

export const precio = (n: number) => String(n).replace('.', ',');

/** Texto de la opción: nombre y precio resumido (entrada / salida por millón de tokens) */
export const textoOpcion = (m: ModeloIa) =>
  `${m.label} · ${precio(m.inputPrice)} / ${precio(m.outputPrice)} $/M${m.available ? '' : ' (no disponible)'}`;

/** Tiempo al primer token y tokens/s medios; «sin medir aún» si no hay muestras */
export const velocidad = (m: ModeloIa) => {
  if (!m.samples) return 'sin medir aún';
  const ttft = m.ttftMs === null ? '' : `${(m.ttftMs / 1000).toFixed(1).replace('.', ',')} s al primer texto`;
  const vel = m.tokPerSec === null ? '' : `${m.tokPerSec} tok/s`;
  return [ttft, vel].filter(Boolean).join(' · ') || 'sin medir aún';
};

/** Línea bajo el desplegable: grupo, nota (o falta de clave) y velocidad del modelo elegido */
export const resumenModelo = (m: ModeloIa) =>
  [m.group, m.available ? m.note : 'falta la clave del proveedor', velocidad(m)].filter(Boolean).join(' · ');

/** Modelos agrupados por proveedor (orden de aparición) y, dentro de cada grupo, de más barato a más caro */
export const agruparModelos = (modelos: ModeloIa[]): { group: string; modelos: ModeloIa[] }[] => {
  const coste = (m: ModeloIa) => m.inputPrice * 5.5 + m.outputPrice * 0.8;
  const grupos: { group: string; modelos: ModeloIa[] }[] = [];
  for (const m of modelos) {
    let g = grupos.find(x => x.group === m.group);
    if (!g) grupos.push(g = { group: m.group, modelos: [] });
    g.modelos.push(m);
  }
  for (const g of grupos) g.modelos.sort((a, b) => coste(a) - coste(b));
  return grupos;
};
