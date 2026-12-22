// Reglas del movimiento: dirección del cambio de pantalla, marca de serie recién hecha e indicador de la barra (SSR, sin DOM)
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createRouter, createMemoryHistory } from 'vue-router';
import { movimientoEntre } from '../utils/movimiento';
import { animaMarca, useRecienMarcada, MARCA_ANIMADA_MS } from '../composables/useRecienMarcada';
import SerieItem from '../components/SerieItem.vue';
import BottomNav from '../components/BottomNav.vue';

const r = (name: string, path: string) => ({ name, path });
const entrenos = r('entrenos', '/entrenos');
const ejercicios = r('ejercicios', '/ejercicios');
const user = r('user', '/user');
const entreno = r('detalleEntreno', '/entreno/5');
const ejercicio = r('detalleEjercicio', '/ejercicio/3');

describe('movimientoEntre', () => {
  it('entrar en un nivel más profundo avanza y volver retrocede', () => {
    for (const hija of [entreno, r('plan', '/plan'), r('estadisticas', '/estadisticas'), r('comparar', '/comparar')]) {
      expect(movimientoEntre(entrenos, hija, 1)).toBe('avanzar');
      expect(movimientoEntre(hija, entrenos, -1)).toBe('volver');
      // Botón «volver» de la pantalla, que hace push
      expect(movimientoEntre(hija, entrenos, 1)).toBe('volver');
    }
    expect(movimientoEntre(ejercicios, ejercicio, 1)).toBe('avanzar');
    // «Atrás» desde una pestaña a la pantalla hija de la que se venía
    expect(movimientoEntre(entrenos, entreno, -1)).toBe('volver');
  });
  it('entre dos pantallas hijas manda el historial', () => {
    expect(movimientoEntre(entreno, ejercicio, 1)).toBe('avanzar');
    expect(movimientoEntre(ejercicio, entreno, -1)).toBe('volver');
  });
  it('entre pestañas, y al saltar de pestaña desde una hija, solo fundido', () => {
    expect(movimientoEntre(entrenos, ejercicios, 1)).toBe('fundido');
    expect(movimientoEntre(user, entrenos, -1)).toBe('fundido');
    expect(movimientoEntre(entreno, user, 1)).toBe('fundido');
  });
  it('carga inicial, login, registro y misma vista no animan', () => {
    expect(movimientoEntre(null, entrenos)).toBeNull();
    expect(movimientoEntre(r('login', '/login'), entrenos, 1)).toBeNull();
    expect(movimientoEntre(entrenos, r('register', '/register'), 1)).toBeNull();
    expect(movimientoEntre(entreno, r('detalleEntreno', '/entreno/9'), 0)).toBeNull();
    expect(movimientoEntre(r('estadisticas', '/estadisticas'), r('estadisticas', '/estadisticas'), 0)).toBeNull();
  });
});

describe('marca de serie recién hecha', () => {
  afterEach(() => vi.useRealTimers());
  it('solo de no hecha a hecha y por el usuario', () => {
    expect(animaMarca(false, true, true)).toBe(true);
    expect(animaMarca(true, true, true)).toBe(false);
    expect(animaMarca(true, false, true)).toBe(false);
    expect(animaMarca(false, true, false)).toBe(false);
  });
  it('se olvida al rato, al desmarcar o al pedirlo', () => {
    vi.useFakeTimers();
    const m = useRecienMarcada();
    m.anotar(1, false, true, true);
    expect(m.recien.value).toBe(1);
    vi.advanceTimersByTime(MARCA_ANIMADA_MS);
    expect(m.recien.value).toBeNull();
    m.anotar(1, false, true, true);
    m.anotar(1, true, false, true);
    expect(m.recien.value).toBeNull();
    m.anotar(2, false, true, true);
    m.olvidar();
    expect(m.recien.value).toBeNull();
  });
  it('una serie ya hecha al abrir no lleva la clase; la recién marcada sí', async () => {
    const serie = { SerieId: 1, Kg: 50, Reps: 8 };
    const pinta = (recien: boolean) => renderToString(createSSRApp({ render: () => h(SerieItem, { serie, n: 1, completada: true, recien }) }));
    expect(await pinta(false)).not.toContain('fila--recien');
    expect(await pinta(true)).toContain('fila--recien');
  });
});

describe('indicador de la barra inferior', () => {
  const pinta = async (ruta: string) => {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:x(.*)*', component: { render: () => null } }] });
    await router.push(ruta);
    return renderToString(createSSRApp({ render: () => h(BottomNav) }).use(router));
  };
  it('se coloca en la pestaña activa, también en rutas hijas, y no sale sin ninguna', async () => {
    expect(await pinta('/entreno/5')).toContain('translateX(0%)');
    expect(await pinta('/ejercicio/3')).toContain('translateX(100%)');
    expect(await pinta('/user')).toContain('translateX(200%)');
    expect(await pinta('/no-existe')).not.toContain('bottom-nav-marca');
  });
});
