// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { setActivePinia, createPinia } from 'pinia';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createRouter, createMemoryHistory } from 'vue-router';
import { useAuthStore } from '../stores/auth';
import { requireAuth } from '../router/guard';
import { asegurarOffline } from '../composables/useOffline';
import BottomNav from '../components/BottomNav.vue';
import SelectorRango from '../components/estadisticas/SelectorRango.vue';
import { OPCIONES_ESTADISTICAS } from '../utils/rango';

// El almacén en memoria de setup.ts no es enumerable (Object.keys(localStorage) sale vacío): aquí se usa uno que sí lo es, como el real
function almacenEnumerable(): Storage {
  const almacen: Record<string, string> = {};
  Object.defineProperties(almacen, {
    getItem: { value: (k: string) => (k in almacen ? almacen[k] : null) },
    setItem: { value: (k: string, v: string) => { almacen[k] = String(v); } },
    removeItem: { value: (k: string) => { delete almacen[k]; } },
    clear: { value: () => { for (const k of Object.keys(almacen)) delete almacen[k]; } },
  });
  return almacen as unknown as Storage;
}

// BottomSheet toca document al montarse: en Node se sustituye por un componente vacío
vi.mock('../composables/useOffline', () => ({ asegurarOffline: vi.fn().mockResolvedValue(null), SIN_ID: 'sin-id' }));
vi.mock('../components/BottomSheet.vue', () => ({ default: { render: () => null } }));

describe('rutas de Estadísticas y Comparar', () => {
  // El router real necesita window (createWebHistory): se comprueba su definición y el guard por separado
  const fuente = readFileSync(new URL('../router/index.ts', import.meta.url), 'utf8');
  it.each([['/estadisticas', 'estadisticas', 'Estadísticas'], ['/comparar', 'comparar', 'Comparar']])('%s tiene nombre, título y guard de sesión', (ruta, nombre, titulo) => {
    const re = new RegExp(`path:\\s*'${ruta}'[\\s\\S]*?\\n\\s*\\}`);
    const bloque = re.exec(fuente)?.[0] ?? '';
    expect(bloque).toMatch(new RegExp(`name:\\s*'${nombre}'`));
    expect(bloque).toMatch(new RegExp(`title:\\s*'${titulo}'`));
    expect(bloque).toMatch(/beforeEnter:\s*requireAuth/);
  });
});

describe('requireAuth', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.stubGlobal('localStorage', almacenEnumerable());
  });
  it('sin sesión redirige a /login y no toca la capa offline', async () => {
    const next = vi.fn();
    await requireAuth({}, {}, next);
    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith('/login');
    expect(asegurarOffline).not.toHaveBeenCalled();
  });
  it('con sesión vigente prepara la cola del usuario y deja pasar', async () => {
    localStorage.setItem('token', 'a.b.c');
    localStorage.setItem('userId', '7');
    localStorage.setItem('exp', String(Math.floor(Date.now() / 1000) + 3600));
    setActivePinia(createPinia());
    const next = vi.fn();
    await requireAuth({}, {}, next);
    expect(asegurarOffline).toHaveBeenCalledWith('7');
    expect(next).toHaveBeenCalledWith();
  });
  it('con la sesión caducada redirige a /login', async () => {
    localStorage.setItem('token', 'a.b.c');
    localStorage.setItem('exp', String(Math.floor(Date.now() / 1000) - 10));
    setActivePinia(createPinia());
    const next = vi.fn();
    await requireAuth({}, {}, next);
    expect(next).toHaveBeenCalledWith('/login');
  });
});

beforeEach(() => vi.clearAllMocks());

describe('logout limpia las copias de Estadísticas', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.stubGlobal('localStorage', almacenEnumerable());
  });
  it('borra mypr_estadisticas:* y respeta otras claves', () => {
    localStorage.setItem('mypr_estadisticas:7:30d', '{}');
    localStorage.setItem('otra', 'x');
    useAuthStore().logout({ avisarServidor: false });
    expect(localStorage.getItem('mypr_estadisticas:7:30d')).toBeNull();
    expect(localStorage.getItem('otra')).toBe('x');
  });
});

/** Renderiza un componente a HTML con un router en memoria situado en `ruta` */
async function renderEn(componente: any, ruta: string, props: Record<string, unknown> = {}) {
  const r = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:p(.*)*', component: { render: () => null } }] });
  await r.push(ruta);
  await r.isReady();
  const app = createSSRApp({ render: () => h(componente, props) });
  app.use(r);
  return renderToString(app);
}

describe('BottomNav', () => {
  const activos = (html: string) => html.split('<a ').slice(1).filter((a) => /class="(?:[^"]* )?active(?: [^"]*)?"/.test(a)).map((a) => />([^<]+)<\/span>/.exec(a)![1]);
  it.each(['/entrenos', '/entreno/5', '/estadisticas', '/comparar', '/plan'])('%s marca Entrenos', async (ruta) => {
    expect(activos(await renderEn(BottomNav, ruta))).toEqual(['Entrenos']);
  });
  it('/ejercicios sigue marcando Ejercicios', async () => {
    expect(activos(await renderEn(BottomNav, '/ejercicios'))).toEqual(['Ejercicios']);
  });
});

describe('SelectorRango', () => {
  it('pinta seis botones, marca el activo y da nombre accesible a todos', async () => {
    const html = await renderEn(SelectorRango, '/estadisticas', { opciones: OPCIONES_ESTADISTICAS, modelValue: '30d', hoy: '2026-12-21' });
    expect(html.match(/<button/g)).toHaveLength(6);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-pressed="true"[^>]*aria-label="Últimos 30 días"|aria-label="Últimos 30 días"[^>]*aria-pressed="true"/);
    expect(html).toContain('aria-label="Elegir fechas"');
    expect(html).not.toContain('tabindex');
  });
  it('con rango personalizado marca el botón de fechas', async () => {
    const html = await renderEn(SelectorRango, '/estadisticas', { opciones: OPCIONES_ESTADISTICAS, modelValue: 'personalizado', hoy: '2026-12-21' });
    expect(html).toMatch(/class="[^"]*sel-cal[^"]* active[^"]*"|class="[^"]*active[^"]*sel-cal[^"]*"/);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
  });
});
