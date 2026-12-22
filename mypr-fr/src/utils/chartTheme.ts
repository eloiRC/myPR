import { Chart as ChartJS, Filler } from 'chart.js';

// Estética común de las gráficas: tipografía de la app, curvas suaves,
// trazos y puntos redondeados, relleno en degradado y tooltips redondeados.

export const CHART_COLORS = {
  // Los datos se dibujan en tinta suave (n7): el ámbar se reserva para lo accionable o en curso
  accent: '#AEB6C4' /* --n7 */,
  pr: '#F2F4F8' /* --judge-white (tinta, = --n8) */,
  surface: '#171A21' /* --n1 */,
} as const;

let themed = false;

export function applyChartTheme() {
  if (themed) return;
  themed = true;

  // Sin Filler, `fill: true` no pinta nada
  ChartJS.register(Filler);

  const d = ChartJS.defaults;
  d.font.family = "'Barlow', system-ui, -apple-system, sans-serif";
  d.font.size = 12;
  d.color = '#8F98A8' /* --n6 */;
  d.borderColor = '#2A2F3B' /* --n3 */;

  // defaults.set crea la ruta aunque ese tipo de elemento aún no esté registrado
  d.set('elements.line', {
    tension: 0.45,
    cubicInterpolationMode: 'monotone',
    borderWidth: 3,
    borderCapStyle: 'round',
    borderJoinStyle: 'round',
  });

  d.set('elements.point', {
    radius: 4,
    hoverRadius: 7,
    hitRadius: 16,
    borderWidth: 2,
    hoverBorderWidth: 3,
  });

  d.set('plugins.tooltip', {
    backgroundColor: '#2A2F3B' /* --n3: se separa del panel n1 */,
    borderColor: '#6F7889' /* --n5 */,
    borderWidth: 1,
    cornerRadius: 4,
    padding: { x: 12, y: 10 },
    caretSize: 6,
    displayColors: false,
    titleColor: '#F2F4F8' /* --n8 */,
    bodyColor: '#F2F4F8' /* --n8 */,
    titleFont: { weight: '600' },
    bodyFont: { weight: '700', size: 13 },
  });

  d.interaction.mode = 'index';
  d.interaction.intersect = false;
}

function hexToRgba(hex: string, alpha: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Serie de línea redondeada con relleno plano muy sutil. */
export function roundedLineDataset(label: string, data: number[], color: string = CHART_COLORS.accent) {
  return {
    label,
    data,
    borderColor: color,
    pointBackgroundColor: CHART_COLORS.surface,
    pointBorderColor: color,
    pointHoverBackgroundColor: color,
    pointHoverBorderColor: CHART_COLORS.surface,
    // Hasta la base del gráfico (el eje ya no tiene por qué empezar en 0)
    fill: 'start' as const,
    // Relleno plano y muy sutil: sin degradados
    backgroundColor: hexToRgba(color, 0.06),
  };
}

const MULTIPLOS = [1, 2, 2.5, 5];
const MAX_INTERVALOS = 4;

/** Pasos «redondos» (1, 2, 2,5 o 5 × 10ⁿ) no menores que `bruto`, de menor a mayor; con `entero`, sin decimales */
function* pasosRedondos(bruto: number, entero: boolean) {
  const minimo = entero ? Math.max(1, bruto) : bruto;
  for (let base = 10 ** Math.floor(Math.log10(minimo)); ; base *= 10) {
    for (const m of MULTIPLOS) {
      const paso = m * base;
      if (paso >= minimo && (!entero || Number.isInteger(paso))) yield paso;
    }
  }
}

/**
 * Límites y paso del eje Y ajustados al rango real de los datos, con margen y como mucho 4 intervalos iguales: así el
 * progreso no queda aplanado contra un eje que empieza en 0. Nunca baja de 0; con un solo punto o todos iguales, el valor
 * queda en medio. `entero`: la marca no admite decimales (reps, segundos o metros).
 */
export function rangoEje(datos: number[], entero = false): { min: number; max: number; paso: number } {
  const v = datos.filter((n) => Number.isFinite(n));
  if (!v.length) return { min: 0, max: 1, paso: 1 };
  const lo = Math.min(...v);
  const hi = Math.max(...v);
  const margen = hi > lo ? (hi - lo) * 0.15 : Math.max(Math.abs(hi) * 0.1, 1);
  const limpio = (n: number) => Math.round(n * 1000) / 1000;
  for (const paso of pasosRedondos((hi - lo + 2 * margen) / MAX_INTERVALOS, entero)) {
    const min = Math.max(0, limpio(Math.floor((lo - margen) / paso) * paso));
    const max = limpio(Math.ceil((hi + margen) / paso) * paso);
    if (Math.round((max - min) / paso) <= MAX_INTERVALOS) return { min, max, paso };
  }
  return { min: 0, max: 1, paso: 1 }; // inalcanzable: la serie de pasos no termina
}

/** Opciones base para líneas y barras: rejilla horizontal discontinua, sin rejilla vertical ni leyenda redundante. */
export function roundedChartOptions(opts: { yTitle?: string; tooltipLabel: (value: number) => string; /** Valores dibujados: ajustan el eje Y a su rango */ datos: number[]; /** Sin decimales en el eje */ entero?: boolean }) {
  const eje = rangoEje(opts.datos, opts.entero);
  return {
    responsive: true,
    // Cifras de los ejes con coma decimal
    locale: 'es-ES',
    maintainAspectRatio: false,
    layout: { padding: { top: 8, right: 8 } },
    scales: {
      y: {
        min: eje.min,
        max: eje.max,
        border: { display: false, dash: [4, 6] },
        grid: { color: '#2A2F3B' /* --n3 */, drawTicks: false },
        ticks: { padding: 10, maxTicksLimit: MAX_INTERVALOS + 1, stepSize: eje.paso, ...(opts.entero ? { precision: 0 } : {}) },
        title: opts.yTitle ? { display: true, text: opts.yTitle } : { display: false },
      },
      x: {
        // Con un solo punto se centra en lugar de quedar pegado al borde
        offset: opts.datos.length === 1,
        border: { display: false },
        grid: { display: false },
        ticks: { padding: 8, maxRotation: 0, autoSkip: true, maxTicksLimit: 6 },
      },
    },
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          label: (context: any) => opts.tooltipLabel(context.raw),
        },
      },
    },
  };
}
