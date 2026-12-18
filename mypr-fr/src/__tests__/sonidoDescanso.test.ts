import { describe, it, expect, beforeEach, vi } from 'vitest';
import { nextTick } from 'vue';

vi.mock('../services/datos', () => ({ guardarAjustesTemporizador: vi.fn().mockResolvedValue({}) }));

import {
  SONIDOS_DESCANSO, SONIDO_POR_DEFECTO, esSonidoDescanso, sonidoDesdeAlmacen, sonidoPorTecla,
  crearAvisoNativo, avisoDescansoWeb,
} from '../native/descanso';

describe('sonido del aviso de fin (mapeo)', () => {
  it('las opciones son alarma, notificación y tap, y el valor por defecto es la alarma de siempre', () => {
    expect([...SONIDOS_DESCANSO]).toEqual(['alarma', 'notificacion', 'tap']);
    expect(SONIDO_POR_DEFECTO).toBe('alarma');
    expect(esSonidoDescanso('tap')).toBe(true);
    expect(esSonidoDescanso('otro')).toBe(false);
    expect(esSonidoDescanso(null)).toBe(false);
  });

  it('migra el boolean antiguo: «1» → alarma, «0» → notificación, nada → alarma', () => {
    expect(sonidoDesdeAlmacen(null, '1')).toBe('alarma');
    expect(sonidoDesdeAlmacen(null, '0')).toBe('notificacion');
    expect(sonidoDesdeAlmacen(null, null)).toBe('alarma');
  });

  it('el valor nuevo manda sobre el antiguo y un valor inválido cae al antiguo o al defecto', () => {
    expect(sonidoDesdeAlmacen('tap', '0')).toBe('tap');
    expect(sonidoDesdeAlmacen('notificacion', '1')).toBe('notificacion');
    expect(sonidoDesdeAlmacen('raro', '0')).toBe('notificacion');
    expect(sonidoDesdeAlmacen('raro', null)).toBe('alarma');
  });

});

describe('selector de sonido (flechas del radiogroup)', () => {
  it('avanza y retrocede de forma circular', () => {
    expect(sonidoPorTecla('alarma', 'ArrowRight')).toBe('notificacion');
    expect(sonidoPorTecla('notificacion', 'ArrowDown')).toBe('tap');
    expect(sonidoPorTecla('tap', 'ArrowRight')).toBe('alarma');
    expect(sonidoPorTecla('alarma', 'ArrowLeft')).toBe('tap');
    expect(sonidoPorTecla('tap', 'ArrowUp')).toBe('notificacion');
  });
  it('ignora el resto de teclas', () => {
    expect(sonidoPorTecla('alarma', 'Enter')).toBeNull();
    expect(sonidoPorTecla('tap', 'Tab')).toBeNull();
  });
});

describe('probarSonido', () => {
  it('en la web no hace nada y devuelve reproducido false', async () => {
    expect(await avisoDescansoWeb.probarSonido('tap')).toEqual({ reproducido: false, volumenCero: false });
    expect(await avisoDescansoWeb.guardarSonido('tap')).toBeNull();
  });

  const plugin = (respuesta: unknown) => {
    const llamadas: unknown[] = [];
    const falso = {
      probarSonido: async (o: unknown) => { llamadas.push(o); return respuesta; },
      guardarSonido: async (o: unknown) => { llamadas.push(o); return respuesta; },
    };
    return { llamadas, aviso: crearAvisoNativo(falso as never, async () => () => {}) };
  };

  it('en el APK envía el sonido elegido y devuelve si se reprodujo', async () => {
    const ok = plugin({ sonido: 'tap', reproducido: true });
    expect(await ok.aviso.probarSonido('tap')).toEqual({ reproducido: true, volumenCero: false });
    expect(ok.llamadas).toEqual([{ sonido: 'tap' }]);
    expect(await plugin({ reproducido: true, volumenCero: true }).aviso.probarSonido('alarma')).toEqual({ reproducido: true, volumenCero: true });
    expect(await plugin({ reproducido: false }).aviso.probarSonido('alarma')).toEqual({ reproducido: false, volumenCero: false });
    expect(await plugin(undefined).aviso.probarSonido('alarma')).toEqual({ reproducido: false, volumenCero: false });
  });

  it('guardarSonido envía el sonido y normaliza los permisos del canal elegido', async () => {
    const p = plugin({ notificacionesActivas: true, finCanalActivo: false });
    expect(await p.aviso.guardarSonido('tap')).toEqual({ notificacionesActivas: true, finCanalActivo: false });
    expect(p.llamadas).toEqual([{ sonido: 'tap' }]);
  });
});

describe('useRestTimer: sonido guardado en local', () => {
  beforeEach(() => { localStorage.clear(); vi.resetModules(); });

  const cargar = async () => (await import('../composables/useRestTimer')).useRestTimer();

  it('sin nada guardado es la alarma', async () => {
    expect((await cargar()).sonido.value).toBe('alarma');
  });

  it('migra la clave antigua «0» a notificación al cargar', async () => {
    localStorage.setItem('mypr_rest_timer_alarma', '0');
    expect((await cargar()).sonido.value).toBe('notificacion');
  });

  it('guardar un sonido escribe la clave nueva, retira la antigua y no acepta valores raros', async () => {
    localStorage.setItem('mypr_rest_timer_alarma', '1');
    const rt = await cargar();
    rt.setSonido('tap');
    await nextTick();
    expect(rt.sonido.value).toBe('tap');
    expect(localStorage.getItem('mypr_rest_timer_sonido')).toBe('tap');
    expect(localStorage.getItem('mypr_rest_timer_alarma')).toBeNull();
    rt.setSonido('basura' as never);
    expect(rt.sonido.value).toBe('tap');
  });
});
