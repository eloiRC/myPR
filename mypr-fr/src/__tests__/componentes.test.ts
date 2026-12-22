// Pruebas de renderizado (SSR, sin DOM) de los componentes de Estadísticas
import { describe, it, expect } from 'vitest';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createRouter, createMemoryHistory } from 'vue-router';
import CalendarioConstancia from '../components/principal/CalendarioConstancia.vue';
import BarrasGrupos from '../components/principal/BarrasGrupos.vue';
import RecordsRango from '../components/estadisticas/RecordsRango.vue';
import CifrasRango from '../components/estadisticas/CifrasRango.vue';
import { respuestaEjemplo } from './fixtures/estadisticas';
import { cubiertoDe } from '../utils/estadisticas';

const router = () => createRouter({ history: createMemoryHistory(), routes: [{ path: '/:x(.*)*', component: { render: () => null } }] });
async function render(c: any, props: Record<string, unknown>) {
  const app = createSSRApp({ render: () => h(c, props) });
  app.use(router());
  return renderToString(app);
}
const cuentaCeldas = (html: string, clase: RegExp) => (html.match(clase) ?? []).length;

describe('CalendarioConstancia', () => {
  const r = respuestaEjemplo('2026-11-22', '2026-12-21', '2026-12-22');
  it('por defecto: 12 semanas y textos anteriores', async () => {
    const html = await render(CalendarioConstancia, { hoy: '2026-12-22', dias: r.dias });
    expect(html).toContain('Últimas 12 semanas');
    expect(html).toContain('Calendario de entrenos, últimas 12 semanas');
    expect(cuentaCeldas(html, /role="gridcell"/g)).toBe(84);
    expect(html).not.toContain('fuera de las fechas');
    expect(html).not.toContain('Año anterior');
  });
  it('con rango: atenúa fuera y la cuenta es la del rango', async () => {
    const html = await render(CalendarioConstancia, {
      hoy: '2026-12-22', dias: r.dias, rango: { desde: '2026-11-22', hasta: '2026-12-21' }, semanas: 12, fin: '2026-12-21', titulo: 'Constancia',
      cuenta: { entrenados: 13, total: 30 },
    });
    expect(html).toContain('13 de 30 días');
    expect(html).toContain('fuera de las fechas');
  });
  it('días sin información: «sin datos», salvo antes de la primera sesión', async () => {
    const dias = r.dias.filter((d) => d.fecha >= '2026-12-01');
    const html = await render(CalendarioConstancia, {
      hoy: '2026-12-22', dias, rango: { desde: '2026-12-07', hasta: '2026-12-21' }, semanas: 12, fin: '2026-12-21', titulo: 'Constancia',
      cubierto: { desde: '2026-12-01', hasta: '2026-12-21' }, primera: '2026-11-01',
    });
    expect(html).toMatch(/mar 3 nov: sin datos/);
    const antes = await render(CalendarioConstancia, {
      hoy: '2026-12-22', dias, rango: { desde: '2026-12-07', hasta: '2026-12-21' }, semanas: 12, fin: '2026-12-21', titulo: 'Constancia',
      cubierto: { desde: '2026-12-01', hasta: '2026-12-21' }, primera: '2026-12-01',
    });
    expect(antes).toMatch(/mar 3 nov[^"]*: sin entreno/);
  });
  it('vista anual: año, navegación y recuento', async () => {
    const todo = respuestaEjemplo('2025-02-20', '2026-12-22', '2026-12-22');
    const html = await render(CalendarioConstancia, {
      hoy: '2026-12-22', dias: todo.dias, rango: { desde: '2025-02-20', hasta: '2026-12-22' }, anual: true, fin: '2026-12-22', titulo: 'Constancia',
      primera: '2025-02-20', cuenta: { entrenados: 287, total: 671 }, cubierto: cubiertoDe(todo),
    });
    expect(html).toContain('287 de 671 días');
    expect(html).toContain('>2026<');
    expect(html).toContain('Año anterior');
    expect(html).toMatch(/2026: \d+ días de entreno/);
  });
  it('13 y 53 columnas', async () => {
    const h14 = await render(CalendarioConstancia, { hoy: '2026-12-22', dias: [], semanas: 14, fin: '2026-12-22', titulo: 'x' });
    expect(cuentaCeldas(h14, /role="gridcell"/g)).toBe(98);
    const h53 = await render(CalendarioConstancia, { hoy: '2026-12-22', dias: [], semanas: 53, fin: '2026-12-22', titulo: 'x' });
    expect(cuentaCeldas(h53, /role="gridcell"/g)).toBe(371);
    expect(h53).toContain('desplaza-ancho');
  });
});

describe('BarrasGrupos', () => {
  const r = respuestaEjemplo('2026-11-22', '2026-12-21');
  it('uso antiguo sin cambios', async () => {
    const html = await render(BarrasGrupos, { grupos: r.grupos.map(({ grupoId, nombre, series }) => ({ grupoId, nombre, series })), seriesDistintas: 208 });
    expect(html).toContain('Series por grupo · 30 días');
    expect(html).not.toContain('aria-expanded');
    expect(html).not.toContain('Ver los');
    expect(cuentaCeldas(html, /class="grupo-item/g)).toBe(5);
  });
  it('ampliado: filas desplegables, «Ver los N grupos», media semanal y nota', async () => {
    const html = await render(BarrasGrupos, { grupos: r.grupos, seriesDistintas: 208, titulo: 'Por grupo muscular', ejercicios: r.ejercicios, semanas: 4.3 });
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('Ver los 7 grupos');
    expect(html).toContain('por semana');
    expect(html).toContain('Una serie cuenta en cada grupo');
  });
  it('volumen: avisa de los ejercicios sin peso y distingue «sin volumen»', async () => {
    const vol = await render(BarrasGrupos, { grupos: r.grupos, seriesDistintas: 208, titulo: 't', ejercicios: r.ejercicios, modo: 'volumen' });
    expect(vol).toContain('Los ejercicios sin peso no suman volumen');
    expect(vol).not.toContain('Core'); // 0 kg
    const sin = await render(BarrasGrupos, { grupos: r.grupos.map((g) => ({ ...g, volumenKg: 0 })), seriesDistintas: 208, titulo: 't', ejercicios: r.ejercicios, modo: 'volumen' });
    expect(sin).toContain('Sin volumen en estas fechas.');
  });
});

describe('RecordsRango', () => {
  const r = respuestaEjemplo('2026-11-22', '2026-12-21');
  const base = { datos: r, hoy: '2026-12-21', siempre: { estado: 'idle', records: [] } };
  it('filas, primeras marcas y mejora junto a «veces»', async () => {
    const html = await render(RecordsRango, base);
    expect(html).toContain('Sentadilla');
    expect(html).toContain('100 kg × 5');
    expect(html).toContain('+7,5 kg · 3 veces');
    expect(html).toContain('Primeras marcas: Hip thrust');
    expect(html).toContain('/ejercicio/12');
  });
  it('vacío con el último récord previo', async () => {
    const v = respuestaEjemplo('2026-12-15', '2026-12-21', '2026-12-21', { vacia: true });
    const html = await render(RecordsRango, { ...base, datos: v });
    expect(html).toContain('Sin récords en estas fechas.');
    expect(html).toContain('El último: Sentadilla, 3 nov');
  });
});

describe('CifrasRango', () => {
  const r = respuestaEjemplo('2026-11-22', '2026-12-21');
  it('comparación neutra y tiempo medio con cobertura', async () => {
    const html = await render(CifrasRango, { totales: r.totales, anterior: r.anterior });
    expect(html).toContain('que antes');
    expect(html).toContain('Tiempo medio');
    expect(html).toContain('de la primera a la última serie marcada');
    expect(cuentaCeldas(html, /<h2/g)).toBe(1);
  });
  it('sin anterior no hay comparación; con 1-2 medidas dice cuántas hacen falta', async () => {
    const html = await render(CifrasRango, { totales: { ...r.totales, duracion: { mediaSeg: null, totalSeg: 0, medidas: 2 } }, anterior: null });
    expect(html).not.toContain('que antes');
    expect(html).toContain('hacen falta 3');
  });
});
