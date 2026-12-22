// Fichas «Tú frente a…» del encabezado de /comparar (SSR, sin DOM)
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createRouter, createMemoryHistory } from 'vue-router';
import { createPinia, setActivePinia } from 'pinia';

const pedirEstado = vi.fn();
vi.mock('../services/comparar', () => ({
  pedirEstado: () => pedirEstado(), pedirDatos: vi.fn(), crearInvitacion: vi.fn(), probarCodigo: vi.fn(), aceptarCodigo: vi.fn(),
  confirmarRelacion: vi.fn(), cambiarMarcas: vi.fn(), terminarRelacion: vi.fn(), guardarApodo: vi.fn(),
}));
// La hoja inferior toca `document` al crearse y cerrada no pinta nada
vi.mock('../components/BottomSheet.vue', () => ({ default: { render: () => null } }));
const { useComparar, limpiarComparar } = await import('../composables/useComparar');
const Comparar = (await import('../views/Comparar.vue')).default;

const rel = (id: string, apodo: string) => ({ id, estado: 'activa' as const, rol: 'invita' as const, apodo, misMarcas: true, marcasActivas: true, caducaEn: null });

async function encabezado(relaciones: ReturnType<typeof rel>[]) {
  pedirEstado.mockResolvedValue({ apodo: 'Yo', relaciones });
  await useComparar().cargarEstado();
  const app = createSSRApp({ render: () => h(Comparar) });
  app.use(createRouter({ history: createMemoryHistory(), routes: [{ path: '/:x(.*)*', component: { render: () => null } }] }));
  const pinia = createPinia();
  app.use(pinia);
  setActivePinia(pinia);
  const html = await renderToString(app);
  return html.slice(html.indexOf('<header'), html.indexOf('</header>'));
}

describe('Comparar: encabezado', () => {
  beforeEach(() => { setActivePinia(createPinia()); limpiarComparar(); });

  it('una persona: ficha con su apodo, sin selector', async () => {
    const html = await encabezado([rel('r1', 'Marta')]);
    expect(html).toContain('frente a');
    expect(html).toContain('Marta');
    expect(html).not.toContain('<select');
  });
  it('varias personas: selector', async () => {
    const html = await encabezado([rel('r1', 'Marta'), rel('r2', 'Leo')]);
    expect(html).toContain('<select');
    expect(html).toContain('Leo');
  });
  it('sin nadie: sin fichas', async () => {
    const html = await encabezado([]);
    expect(html).toContain('Comparar');
    expect(html).toContain('Gestionar conexiones');
    expect(html).not.toContain('frente a');
  });
});
