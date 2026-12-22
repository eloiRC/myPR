// Estados de las tarjetas de la portada (SSR, sin DOM)
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createRouter, createMemoryHistory } from 'vue-router';
import UltimosSieteDias from '../components/principal/UltimosSieteDias.vue';
import TarjetaCompararPortada from '../components/principal/TarjetaCompararPortada.vue';
import TarjetaPlanPortada from '../components/plan/TarjetaPlanPortada.vue';
import { reiniciarPlan, usePlan } from '../composables/usePlan';
import { fechaLocal } from '../utils/rango';
import { CLAVE_CACHE_PLAN } from '../utils/bloque';
import type { ResumenEntrenos } from '../utils/constancia';

const router = () => createRouter({ history: createMemoryHistory(), routes: [{ path: '/:x(.*)*', component: { render: () => null } }] });
async function render(c: any, props: Record<string, unknown> = {}) {
  const app = createSSRApp({ render: () => h(c, props) });
  app.use(router());
  return (await renderToString(app)).replace(/<!--[^>]*-->/g, '');
}
const cuenta = (html: string, re: RegExp) => (html.match(re) ?? []).length;

const resumen = (cambios: Partial<ResumenEntrenos> = {}): ResumenEntrenos => ({
  hoy: '2026-12-22', desde: '2026-10-05',
  dias: [
    { fecha: '2026-12-10', entrenos: 3, series: 51, cargaTotal: 18300 },
    { fecha: '2026-12-21', entrenos: 4, series: 64, cargaTotal: 26100 },
  ],
  racha: { actual: 6, mejor: 9, minDias: 2 }, prs: { total: 9, ultimos30: 3, ultimos7: 2 },
  entrenosMes: 11, entrenosTotal: 40, grupos: [], seriesDistintas: 0, ...cambios,
});
const siete = (r: ResumenEntrenos, hoyLocal = '2026-12-22') => render(UltimosSieteDias, { resumen: r, hoyLocal });

describe('UltimosSieteDias', () => {
  it('cifras, «antes», rango y pie', async () => {
    const html = await siete(resumen());
    for (const t of ['16 – 22 dic', 'antes 3', 'antes 51', 'antes 18,3', '6 semanas', 'la mejor, 9', '2 nuevos', 'Diciembre', '11 entrenos', 'hasta hoy']) expect(html).toContain(t);
    expect(cuenta(html, /<a /g)).toBe(1);
  });
  it('sin récords de 7 días en el resumen, la celda no está', async () => {
    const html = await siete(resumen({ prs: { total: 9, ultimos30: 3 } }));
    expect(html).not.toContain('Récords');
    expect(html).toContain('Racha');
  });
  it('sin datos anteriores completos no se inventa un 0', async () => {
    const html = await siete(resumen({ desde: '2026-12-14' }));
    expect(html).not.toContain('antes');
    expect(html).not.toContain('días anteriores');
  });
  it('desde 100 t la cifra va sin decimal', async () => {
    const html = await siete(resumen({ dias: [{ fecha: '2026-12-21', entrenos: 4, series: 64, cargaTotal: 123400 }] }));
    expect(html).toContain('aria-label="123"');
  });
  it('instantánea atrasada: lo dice y marca los días sin datos', async () => {
    const html = await siete(resumen({ hoy: '2026-12-20' }));
    expect(html).toContain('Datos del 20 dic');
    expect(html).toContain('hasta el 20 dic');
    expect(cuenta(html, /class="[^"]*\bsd\b/g)).toBe(2);
  });
  it('instantánea más vieja que la ventana: ni cifras ni pie', async () => {
    const html = await siete(resumen({ hoy: '2026-12-01' }));
    expect(html).toContain('sin datos recientes');
    expect(html).not.toContain('Racha');
    expect(html).not.toContain('antes');
  });
});

describe('TarjetaCompararPortada', () => {
  const cmp = (comparar: Record<string, unknown>) => render(TarjetaCompararPortada, { comparar });
  it('conectado: apodo y pareja', async () => {
    const html = await cmp({ activas: 1, porConfirmar: 0, apodo: 'Marta' });
    expect(html).toContain('Con Marta');
    expect(html).toContain('class="duo"');
  });
  it('sin red (sin apodo)', async () => {
    expect(await cmp({ activas: 1, porConfirmar: 0 })).toContain('Con 1 persona');
  });
  it('aviso pendiente y sin nadie: sin pareja', async () => {
    const aviso = await cmp({ activas: 0, porConfirmar: 1, apodo: 'Marta' });
    expect(aviso).toContain('Marta ha usado tu código');
    expect(aviso).toContain('1 aviso');
    expect(aviso).not.toContain('class="duo"');
    const solo = await cmp({ activas: 0, porConfirmar: 0 });
    expect(solo).toContain('Tus semanas frente a las de otra persona');
    expect(solo).not.toContain('class="duo"');
  });
});

describe('TarjetaPlanPortada', () => {
  beforeEach(() => { localStorage.clear(); reiniciarPlan(); });
  const semana = (n: number) => ({ n, lunes: '2026-12-07', tipo: n === 6 ? 'descarga' : 'acumulacion', rir: 2, factorVolumen: 1, nota: null, volumen: [] });
  const plan = (bloque: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({
    disponible: true,
    bloque: { nombre: 'Fuerza + Hyrox', fase: 'en_curso', semanaActual: 3, totalSemanas: 6, fechaFin: '2027-01-17', semanas: [1, 2, 3, 4, 5, 6].map(semana), ...bloque },
    estaSemana: { semana: 3, tipo: 'acumulacion', sesionesHechas: 1, sesionesPrevistas: 3, hechas: [{ sesion: 'A', nombre: 'Torso A', fecha: '2026-12-21' }], pendientes: ['B', 'C'] },
    hoyToca: { sesion: 'B', nombre: 'Pierna A', ejes: [{ nombre: 'Sentadilla', series: [] }, { nombre: 'Peso muerto rumano', series: [] }], yaEntrenadoHoy: false },
    ...extra,
  });
  const pintar = (raw: unknown) => {
    localStorage.setItem(CLAVE_CACHE_PLAN, JSON.stringify({ guardadoEn: Date.now(), raw }));
    return render(TarjetaPlanPortada, { hoyLocal: fechaLocal() });
  };

  it('bloque en curso: semana, tira, hoy toca y sesiones', async () => {
    const html = await pintar(plan());
    for (const t of ['Fuerza + Hyrox', 'Semana 3 de 6', 'RIR 2', '17 ene', 'Hoy toca', 'Pierna A', 'Sentadilla · Peso muerto rumano', 'Torso A', 'Abrir el plan']) expect(html).toContain(t);
    expect(cuenta(html, /class="sem[ "]/g)).toBe(6);
    expect(cuenta(html, /class="ses hecha"/g)).toBe(1);
    expect(cuenta(html, /class="ses toca"/g)).toBe(1);
  });
  it('ya entrenado hoy: «Siguiente entreno» y ninguna sesión marcada como de hoy', async () => {
    const html = await pintar(plan({}, { hoyToca: { sesion: 'B', nombre: 'Pierna A', ejes: [], yaEntrenadoHoy: true } }));
    expect(html).toContain('Siguiente entreno');
    expect(html).not.toContain('class="ses toca"');
  });
  it('bloque largo: la tira se reparte en varias filas', async () => {
    const html = await pintar(plan({ totalSemanas: 16, semanas: Array.from({ length: 16 }, (_, i) => semana(i + 1)) }));
    expect(html).toContain('repeat(8, minmax(0, 1fr))');
  });
  it('próximo, terminado, propuesta y sin plan: el texto de siempre, sin detalle', async () => {
    const casos: [unknown, string][] = [
      [plan({ fase: 'previo', fechaInicio: '2027-01-04' }), 'Empieza el lun 4 ene'],
      [plan({ fase: 'terminado' }), 'Bloque terminado: planifica el siguiente'],
      [{ disponible: true, bloque: null, propuestaPendiente: { proposalId: 1, tipo: 'crear' } }, 'Propuesta pendiente'],
      [{ disponible: true, bloque: null }, 'Sin plan'],
    ];
    for (const [raw, texto] of casos) {
      reiniciarPlan();
      const html = await pintar(raw);
      expect(html).toContain(texto);
      expect(html).not.toContain('Hoy toca');
      expect(html).not.toContain('Esta semana');
    }
  });
});

describe('TarjetaPlanPortada: sin datos, copias viejas y semana completa', () => {
  beforeEach(() => { localStorage.clear(); localStorage.setItem('token', 'tok'); reiniciarPlan(); });
  afterEach(() => { vi.unstubAllGlobals(); });

  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const pintar = (hoyLocal = fechaLocal()) => render(TarjetaPlanPortada, { hoyLocal });
  const raw = (extra: Record<string, unknown> = {}) => ({
    disponible: true,
    bloque: { nombre: 'Base', fase: 'en_curso', semanaActual: 1, totalSemanas: 4, fechaFin: '2027-01-17', semanas: [] },
    estaSemana: { semana: 1, sesionesHechas: 1, sesionesPrevistas: 2, hechas: [{ sesion: 'A', nombre: 'Torso' }], pendientes: ['B'] },
    hoyToca: { sesion: 'B', nombre: 'Pierna', ejes: [] },
    ...extra,
  });
  const conCopia = (r: unknown, guardadoEn = Date.now()) => localStorage.setItem(CLAVE_CACHE_PLAN, JSON.stringify({ guardadoEn, raw: r }));
  const cargar = async (respuesta: () => Promise<Response>) => { vi.stubGlobal('fetch', vi.fn().mockImplementation(respuesta)); await usePlan().cargar(); };

  it('cargando: esqueleto, sin afirmar «Sin plan»', async () => {
    const html = await pintar();
    expect(html).toContain('aria-label="Plan: cargando"');
    expect(html).toContain('esqueleto');
    expect(html).not.toContain('Sin plan');
  });
  it.each([
    ['sin red', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['error 500', () => Promise.resolve(json(500, { error: 'x' }))],
  ])('%s y sin copia: lo dice', async (_, respuesta) => {
    await cargar(respuesta);
    const html = await pintar();
    expect(html).toContain('No se pudo cargar · Ábrelo para reintentar');
    expect(html).not.toContain('Sin plan');
  });
  it('el servidor dice que no hay plan: «Sin plan»', async () => {
    await cargar(() => Promise.resolve(json(200, { disponible: false })));
    expect(await pintar()).toContain('Sin plan');
  });
  it('sin acceso: ni detalle guardado ni «Sin plan»', async () => {
    conCopia(raw());
    await cargar(() => Promise.resolve(json(403, { error: 'x' })));
    const html = await pintar();
    expect(html).toContain('no está activado');
    expect(html).not.toContain('Hoy toca');
  });
  it('sin estaSemana o sin hoyToca se omite solo ese bloque', async () => {
    conCopia(raw({ estaSemana: null }));
    const sinSemana = await pintar();
    expect(sinSemana).toContain('Hoy toca');
    expect(sinSemana).not.toContain('Esta semana');
    reiniciarPlan();
    conCopia(raw({ hoyToca: null }));
    const sinHoy = await pintar();
    expect(sinHoy).toContain('Esta semana');
    expect(sinHoy).not.toContain('toca-caja');
  });
  it('semana completa: «Siguiente entreno» apagado', async () => {
    conCopia(raw({ estaSemana: { semana: 1, sesionesHechas: 2, sesionesPrevistas: 2, hechas: [{ sesion: 'A', nombre: 'Torso' }, { sesion: 'B', nombre: 'Pierna' }], pendientes: [] } }));
    const html = await pintar();
    expect(html).toContain('Siguiente entreno');
    expect(html).toContain('apagado');
    expect(html).not.toContain('Hoy toca');
  });
  it('copia de otro día: sin «Hoy toca» ni sesión marcada, con su fecha también en el nombre del enlace', async () => {
    conCopia(raw(), new Date(2026, 11, 20, 12).getTime());
    const html = await pintar('2026-12-22');
    expect(html).not.toContain('Hoy toca');
    expect(html).not.toContain('toca-caja');
    expect(html).not.toContain('class="ses toca"');
    expect(html).not.toContain('hasta el');
    expect(html).toMatch(/class="fin"[^>]*>Datos del 20 dic/);
    expect(html).toMatch(/aria-label="Plan: Base[^"]*Datos del 20 dic/);
  });
});
