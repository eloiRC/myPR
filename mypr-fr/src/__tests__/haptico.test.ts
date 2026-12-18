import { describe, it, expect, vi } from 'vitest';
import {
  crearHaptico, patronWeb, normalizarIntensidad, duracionWeb, PATRONES_WEB, TICK_MIN_MS, SECUENCIA_PRUEBA,
  CLAVE_INTENSIDAD, ERROR_MIN_MS, INTENSIDADES, PULSO_MAX_MS, type DepsHaptico, type PluginHaptico, type PatronHaptico,
} from '../native/haptico';
import { decidirAvisoCoach, rutaCoach, rutaDesdeUrl, textoAviso, crearNotificacionesNativas, notificacionesWeb } from '../native/notificaciones';

const montar = (o: Partial<DepsHaptico> & { guardado?: string | null } = {}) => {
  let t = 1000;
  const almacen = new Map<string, string>();
  if (o.guardado != null) almacen.set(CLAVE_INTENSIDAD, o.guardado);
  const vibrar = vi.fn();
  const plugin = { reproducir: vi.fn().mockResolvedValue({ reproducido: true }), configurar: vi.fn().mockResolvedValue({}) } satisfies PluginHaptico;
  const deps: DepsHaptico = {
    plugin: null,
    vibrar,
    ahora: () => t,
    leer: () => almacen.get(CLAVE_INTENSIDAD) ?? null,
    guardar: (v) => { almacen.set(CLAVE_INTENSIDAD, v); },
    esperar: vi.fn().mockResolvedValue(undefined),
    ...o,
  };
  return { h: crearHaptico(deps), vibrar, plugin, almacen, avanzar: (ms: number) => { t += ms; }, deps };
};

describe('intensidad', () => {
  it('por defecto es normal y se lee lo guardado', () => {
    expect(montar().h.intensidad.value).toBe('normal');
    expect(montar({ guardado: 'suave' }).h.intensidad.value).toBe('suave');
    expect(montar({ guardado: 'basura' }).h.intensidad.value).toBe('normal');
  });

  it('normalizarIntensidad', () => {
    expect(normalizarIntensidad('fuerte')).toBe('fuerte');
    expect(normalizarIntensidad(3)).toBe('normal');
    expect(normalizarIntensidad(null)).toBe('normal');
    expect(normalizarIntensidad('muyfuerte')).toBe('muyfuerte');
    expect(normalizarIntensidad('maxima')).toBe('maxima');
    expect(normalizarIntensidad('Maxima')).toBe('normal');
  });

  it('hay seis niveles ordenados de menor a mayor (el slider usa el índice)', () => {
    expect(INTENSIDADES).toEqual(['apagado', 'suave', 'normal', 'fuerte', 'muyfuerte', 'maxima']);
    expect(montar({ guardado: 'maxima' }).h.intensidad.value).toBe('maxima');
  });

  it('setIntensidad guarda y lo sincroniza con el plugin nativo', () => {
    const m = montar();
    const h = crearHaptico({ ...m.deps, plugin: m.plugin, vibrar: null });
    expect(m.plugin.configurar).toHaveBeenCalledWith({ intensidad: 'normal' });
    h.setIntensidad('fuerte');
    expect(m.almacen.get(CLAVE_INTENSIDAD)).toBe('fuerte');
    expect(m.plugin.configurar).toHaveBeenLastCalledWith({ intensidad: 'fuerte' });
    h.setIntensidad('nada' as any);
    expect(h.intensidad.value).toBe('normal');
  });
});

describe('web (navigator.vibrate)', () => {
  it('cada acción usa su patrón', () => {
    const { h, vibrar } = montar({ guardado: 'normal' });
    h.hecha();
    expect(vibrar).toHaveBeenLastCalledWith(PATRONES_WEB.hecha);
    h.record();
    expect(vibrar).toHaveBeenLastCalledWith(PATRONES_WEB.record);
    h.finDescanso();
    expect(vibrar).toHaveBeenLastCalledWith(PATRONES_WEB.finDescanso);
    h.borrar(); h.deshacer(); h.error(); h.coach();
    expect(vibrar).toHaveBeenCalledTimes(7);
  });

  it('apagado no vibra', () => {
    const { h, vibrar } = montar({ guardado: 'apagado' });
    h.hecha(); h.tick(); h.error(); h.finDescanso();
    expect(vibrar).not.toHaveBeenCalled();
  });

  it('suave acorta y fuerte alarga los pulsos sin tocar las pausas', () => {
    const base = PATRONES_WEB.record;
    const suave = patronWeb('record', 'suave')!;
    const fuerte = patronWeb('record', 'fuerte')!;
    expect(patronWeb('record', 'normal')).toEqual(base);
    expect(patronWeb('record', 'apagado')).toBeNull();
    base.forEach((ms, k) => {
      if (k % 2 === 1) { expect(suave[k]).toBe(ms); expect(fuerte[k]).toBe(ms); }
      else { expect(suave[k]).toBeLessThan(ms); expect(fuerte[k]).toBeGreaterThan(ms); }
    });
  });

  it('muy fuerte y máxima alargan más que fuerte, sin pasar del tope ni acortar pulsos largos', () => {
    for (const p of Object.keys(PATRONES_WEB) as PatronHaptico[]) {
      const f = patronWeb(p, 'fuerte')!, mf = patronWeb(p, 'muyfuerte')!, mx = patronWeb(p, 'maxima')!;
      PATRONES_WEB[p].forEach((ms, k) => {
        if (k % 2 === 1) { expect(mf[k]).toBe(ms); expect(mx[k]).toBe(ms); return; }
        expect(f[k]).toBeLessThanOrEqual(mf[k]);
        expect(mf[k]).toBeLessThanOrEqual(mx[k]);
        expect(mx[k]).toBeGreaterThanOrEqual(ms);
        expect(mx[k]).toBeLessThanOrEqual(Math.max(ms, PULSO_MAX_MS));
      });
    }
    expect(patronWeb('hecha', 'maxima')![0]).toBeGreaterThan(patronWeb('hecha', 'fuerte')![0]);
    // un pulso largo (fin del descanso) no se toca por encima de normal
    expect(patronWeb('finDescanso', 'maxima')).toEqual(PATRONES_WEB.finDescanso);
  });

  it('muy fuerte y máxima vibran por navigator.vibrate', () => {
    for (const i of ['muyfuerte', 'maxima'] as const) {
      const { h, vibrar } = montar({ guardado: i });
      h.hecha();
      expect(vibrar).toHaveBeenLastCalledWith(patronWeb('hecha', i));
    }
  });

  it('un pulso nunca baja del mínimo', () => {
    for (const p of Object.keys(PATRONES_WEB) as PatronHaptico[]) {
      for (const v of patronWeb(p, 'suave')!.filter((_, k) => k % 2 === 0)) expect(v).toBeGreaterThanOrEqual(5);
    }
  });

  it('sin navigator.vibrate no hace nada ni lanza', () => {
    const { h } = montar({ vibrar: null });
    expect(h.soportado).toBe(false);
    expect(() => { h.hecha(); h.tick(); h.finDescanso(); }).not.toThrow();
  });

  it('si vibrar lanza, se traga el error', () => {
    const { h } = montar({ vibrar: () => { throw new Error('no'); } });
    expect(() => h.error()).not.toThrow();
  });
});

describe('tick con limitador', () => {
  it('descarta ticks más juntos que el mínimo y deja pasar el siguiente', () => {
    const { h, vibrar, avanzar } = montar();
    h.tick();
    avanzar(TICK_MIN_MS - 1);
    h.tick();
    expect(vibrar).toHaveBeenCalledTimes(1);
    avanzar(1);
    h.tick();
    expect(vibrar).toHaveBeenCalledTimes(2);
  });

  it('el primer tick siempre suena y el limitador no afecta a otros patrones', () => {
    const { h, vibrar } = montar();
    h.tick();
    h.hecha();
    h.hecha();
    expect(vibrar).toHaveBeenCalledTimes(3);
  });

  it('un tick descartado no retrasa el siguiente', () => {
    const { h, vibrar, avanzar } = montar();
    h.tick();
    avanzar(30); h.tick(); // descartado
    avanzar(30); h.tick(); // 60 ms desde el último que sonó
    expect(vibrar).toHaveBeenCalledTimes(2);
  });
});

describe('nativo (plugin Haptico)', () => {
  it('manda el nombre del patrón y no usa navigator.vibrate', () => {
    const m = montar();
    const h = crearHaptico({ ...m.deps, plugin: m.plugin });
    expect(h.nativo).toBe(true);
    h.hecha(); h.record(); h.finDescanso(); h.borrar(); h.deshacer(); h.error(); h.coach();
    expect(m.plugin.reproducir.mock.calls.map(c => c[0].patron)).toEqual(['hecha', 'record', 'finDescanso', 'borrar', 'deshacer', 'error', 'coach']);
    expect(m.vibrar).not.toHaveBeenCalled();
  });

  it('con intensidad apagada no llama al plugin; el plugin conoce la intensidad por configurar', () => {
    const m = montar({ guardado: 'apagado' });
    const h = crearHaptico({ ...m.deps, plugin: m.plugin });
    h.hecha();
    expect(m.plugin.reproducir).not.toHaveBeenCalled();
    expect(m.plugin.configurar).toHaveBeenCalledWith({ intensidad: 'apagado' });
  });

  it('si el plugin falla (rechazo o excepción) no rompe nada', async () => {
    const m = montar();
    const h = crearHaptico({ ...m.deps, plugin: { reproducir: () => Promise.reject(new Error('x')), configurar: () => { throw new Error('y'); } } });
    expect(() => h.hecha()).not.toThrow();
    await Promise.resolve();
  });

  it('el tick nativo también está limitado', () => {
    const m = montar();
    const h = crearHaptico({ ...m.deps, plugin: m.plugin });
    h.tick(); h.tick();
    expect(m.plugin.reproducir).toHaveBeenCalledTimes(1);
  });
});

describe('probar', () => {
  it('reproduce la secuencia completa en orden con pausas', async () => {
    const m = montar();
    await m.h.probar();
    expect(m.vibrar).toHaveBeenCalledTimes(SECUENCIA_PRUEBA.length);
    expect(m.vibrar.mock.calls[0][0]).toEqual(PATRONES_WEB.tick);
    expect(m.vibrar.mock.calls[SECUENCIA_PRUEBA.length - 1][0]).toEqual(PATRONES_WEB.finDescanso);
    expect(m.deps.esperar).toHaveBeenCalledWith(duracionWeb('tick') + SECUENCIA_PRUEBA[0].pausaMs);
    expect(m.h.probando.value).toBe(false);
  });

  it('apagado no hace nada y no se solapan dos pruebas', async () => {
    const off = montar({ guardado: 'apagado' });
    await off.h.probar();
    expect(off.vibrar).not.toHaveBeenCalled();

    let soltar: () => void = () => {};
    const m = montar({ esperar: () => new Promise<void>(r => { soltar = r; }) });
    const p1 = m.h.probar();
    expect(m.h.probando.value).toBe(true);
    await m.h.probar();
    expect(m.vibrar).toHaveBeenCalledTimes(1);
    for (let i = 0; i < SECUENCIA_PRUEBA.length; i++) { soltar(); await Promise.resolve(); await Promise.resolve(); }
    await p1;
    expect(m.h.probando.value).toBe(false);
  });
});

describe('aviso del entrenador', () => {
  it('decide según visibilidad y plataforma', () => {
    expect(decidirAvisoCoach({ oculta: true, nativo: true })).toBe('notificacion');
    expect(decidirAvisoCoach({ oculta: true, nativo: false })).toBe('nada');
    expect(decidirAvisoCoach({ oculta: false, nativo: true })).toBe('haptico');
    expect(decidirAvisoCoach({ oculta: false, nativo: false })).toBe('haptico');
  });

  it('rutas y enlaces del aviso', () => {
    expect(rutaCoach(7)).toBe('/entreno/7?chat=1');
    expect(rutaCoach(undefined)).toBe('/user?chat=1');
    expect(rutaCoach(0)).toBe('/user?chat=1');
    expect(rutaDesdeUrl('mypr://app/entreno/7?chat=1')).toBe('/entreno/7?chat=1');
    expect(rutaDesdeUrl('https://otro.com/entreno/7')).toBeNull();
    expect(rutaDesdeUrl(null)).toBeNull();
    // Lista blanca: nada fuera de las rutas conocidas
    expect(rutaDesdeUrl('mypr://app/entreno/actual?chat=1')).toBe('/entreno/actual?chat=1');
    expect(rutaDesdeUrl('mypr://app/user')).toBe('/user');
    expect(rutaDesdeUrl('mypr://app/entrenos')).toBe('/entrenos');
    expect(rutaDesdeUrl('mypr://app/login')).toBeNull();
    expect(rutaDesdeUrl('mypr://app/entreno/7?chat=1&x=1')).toBeNull();
    expect(rutaDesdeUrl('mypr://app/entreno/7/../../login')).toBeNull();
    expect(rutaDesdeUrl('mypr://app//evil.com')).toBeNull();
    expect(rutaDesdeUrl('mypr://app/entreno/abc')).toBeNull();
  });

  it('textoAviso quita marcas y recorta', () => {
    expect(textoAviso('**Hola** `x`\n\n# Plan')).toBe('Hola x Plan');
    expect(textoAviso('')).toBe('Respuesta lista');
    const largo = textoAviso('palabra '.repeat(100));
    expect(largo.length).toBeLessThanOrEqual(181);
    expect(largo.endsWith('…')).toBe(true);
  });

  it('el plugin nativo se envuelve sin lanzar', async () => {
    const p = { mostrarCoach: vi.fn().mockResolvedValue({ mostrada: true }), quitarCoach: vi.fn().mockResolvedValue(undefined), solicitarPermiso: vi.fn().mockResolvedValue({ activas: false }) };
    const n = crearNotificacionesNativas(p);
    expect(await n.mostrarCoach({ titulo: 't', texto: 'x', entrenoId: 3 })).toBe(true);
    expect(p.mostrarCoach).toHaveBeenCalledWith({ titulo: 't', texto: 'x', entrenoId: 3 });
    expect(await n.solicitarPermiso()).toBe(false);
    const roto = crearNotificacionesNativas({ mostrarCoach: () => Promise.reject(new Error('x')), quitarCoach: () => Promise.reject(new Error('x')), solicitarPermiso: () => Promise.reject(new Error('x')) });
    expect(await roto.mostrarCoach({ titulo: 't', texto: 'x' })).toBe(false);
    await expect(roto.quitarCoach()).resolves.toBeUndefined();
    expect(await notificacionesWeb.mostrarCoach({ titulo: 't', texto: 'x' })).toBe(false);
  });
});

describe('error con limitador', () => {
  it('varios errores seguidos suenan una vez; pasado el plazo vuelve a sonar', () => {
    const { h, vibrar, avanzar } = montar();
    h.error(); h.error(); h.error();
    expect(vibrar).toHaveBeenCalledTimes(1);
    avanzar(ERROR_MIN_MS);
    h.error();
    expect(vibrar).toHaveBeenCalledTimes(2);
  });
});
