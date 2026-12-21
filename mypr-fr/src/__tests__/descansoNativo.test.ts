import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { nextTick } from 'vue';

vi.mock('../services/datos', () => ({ guardarAjustesTemporizador: vi.fn().mockResolvedValue({}) }));

import {
  useRestTimer, empujarProxima, comandosNativos, estadoDesdeNativo, activarAvisoNativo, avisoNativoActivo,
  iniciarEstado, pausarEstado, ajustarEstado, reanudarEstado, QUITAR_FIN_VISIBLE_MS,
} from '../composables/useRestTimer';
import { ESTADO_NATIVO_VACIO, crearAvisoNativo, avisoDescansoWeb, limpiarUsuarioNativo, type AvisoDescanso, type EstadoNativo } from '../native/descanso';
import { textoSerieSiguiente, siguienteTrasSerie } from '../utils/entreno';

const T0 = 2_000_000;

describe('comandosNativos (lógica pura)', () => {
  it('inicio, cierre y sin cambios', () => {
    const e = iniciarEstado(90, T0);
    expect(comandosNativos(null, e, true, T0)).toEqual([{ tipo: 'iniciar', finMs: T0 + 90_000, totalMs: 90_000 }]);
    expect(comandosNativos(e, null, false, T0)).toEqual([{ tipo: 'cerrar' }]);
    expect(comandosNativos(null, null, false, T0)).toEqual([]);
    expect(comandosNativos(e, { ...e }, false, T0)).toEqual([]);
  });

  it('reinicio con otro descanso en marcha vuelve a iniciar', () => {
    const e = iniciarEstado(90, T0);
    const otro = iniciarEstado(60, T0 + 5000);
    expect(comandosNativos(e, otro, true, T0 + 5000)[0]).toMatchObject({ tipo: 'iniciar', totalMs: 60_000 });
  });

  it('pausa, reanudar y ajuste', () => {
    const e = iniciarEstado(60, T0);
    const p = pausarEstado(e, T0 + 20_000);
    expect(comandosNativos(e, p, false, T0 + 20_000)).toEqual([{ tipo: 'pausar', restanteMs: 40_000 }]);
    const r = reanudarEstado(p, T0 + 30_000);
    expect(comandosNativos(p, r, false, T0 + 30_000)).toEqual([{ tipo: 'reanudar', finMs: T0 + 70_000 }]);
    expect(comandosNativos(e, ajustarEstado(e, 15_000, T0 + 1000), false, T0 + 1000)).toEqual([{ tipo: 'ajustar', deltaMs: 15_000 }]);
    expect(comandosNativos(p, ajustarEstado(p, -15_000, T0), false, T0)).toEqual([{ tipo: 'ajustar', deltaMs: -15_000 }]);
  });

  it('restaurar en pausa: inicia y pausa', () => {
    const p = pausarEstado(iniciarEstado(60, T0), T0 + 20_000);
    expect(comandosNativos(null, p, true, T0 + 50_000)).toEqual([
      { tipo: 'iniciar', finMs: T0 + 90_000, totalMs: 60_000 },
      { tipo: 'pausar', restanteMs: 40_000 },
    ]);
  });

  it('estadoDesdeNativo', () => {
    expect(estadoDesdeNativo(ESTADO_NATIVO_VACIO)).toBeNull();
    expect(estadoDesdeNativo({ activo: true, totalMs: 60_000, finMs: T0, pausadoMs: null })).toEqual({ totalMs: 60_000, finMs: T0, pausadoMs: null });
    expect(estadoDesdeNativo({ activo: true, totalMs: 60_000, finMs: null, pausadoMs: 5000 })).toEqual({ totalMs: 60_000, finMs: null, pausadoMs: 5000 });
  });
});

describe('textoSerieSiguiente', () => {
  const series = [
    { SerieId: 1, ExerciciId: 7, Kg: 80, Reps: 8 },
    { SerieId: 2, ExerciciId: 9, Kg: 20, Reps: 10 },
    { SerieId: 3, ExerciciId: 7, Kg: 82.5, Reps: 8 },
  ];
  it('numera dentro del ejercicio y usa coma decimal', () => {
    expect(textoSerieSiguiente(series[2], series, { unitat: 'reps', usaPes: true })).toBe('Serie 2 · 82,5 kg × 8 reps');
    expect(textoSerieSiguiente(series[1], series, { unitat: 'reps', usaPes: true })).toBe('Serie 1 · 20 kg × 10 reps');
  });

  it('unidad en segundos: «45 s» y «1:30 min»', () => {
    const s = [{ SerieId: 1, ExerciciId: 4, Kg: 10, Reps: 45 }, { SerieId: 2, ExerciciId: 4, Kg: 10, Reps: 90 }];
    expect(textoSerieSiguiente(s[0], s, { unitat: 's', usaPes: true })).toBe('Serie 1 · 10 kg × 45 s');
    expect(textoSerieSiguiente(s[1], s, { unitat: 's', usaPes: false })).toBe('Serie 2 · 1:30 min');
  });

  it('unidad en metros y sin peso', () => {
    const s = [{ SerieId: 1, ExerciciId: 5, Kg: 0, Reps: 200 }];
    expect(textoSerieSiguiente(s[0], s, { unitat: 'm', usaPes: false })).toBe('Serie 1 · 200 m');
    expect(textoSerieSiguiente({ SerieId: 1, ExerciciId: 5, Kg: 0, Reps: 12 }, [{ SerieId: 1, ExerciciId: 5, Kg: 0, Reps: 12 }], { unitat: 'reps', usaPes: false })).toBe('Serie 1 · 12 reps');
  });

  it('ejercicios intercalados (A1 B1 A2): numera dentro de su ejercicio', () => {
    const s = [
      { SerieId: 1, ExerciciId: 1, Kg: 50, Reps: 10 },
      { SerieId: 2, ExerciciId: 2, Kg: 30, Reps: 10 },
      { SerieId: 3, ExerciciId: 1, Kg: 50, Reps: 10 },
    ];
    expect(textoSerieSiguiente(s[2], s, { unitat: 'reps', usaPes: true })).toBe('Serie 2 · 50 kg × 10 reps');
  });
});

describe('siguienteTrasSerie', () => {
  const s = (id: number) => ({ SerieId: id, ExerciciId: 1, Kg: 10, Reps: 5 });
  const series = [s(1), s(2), s(3), s(4)];
  const hechas = (...ids: number[]) => (id: number) => ids.includes(id);

  it('la pendiente siguiente a la hecha, no la primera pendiente', () => {
    // Se salta la 2 y se hace la 3: sigue la 4
    expect(siguienteTrasSerie(series, 3, hechas(1, 3))?.SerieId).toBe(4);
    expect(siguienteTrasSerie(series, 1, hechas(1))?.SerieId).toBe(2);
  });
  it('si detrás no queda ninguna, la primera pendiente anterior', () => {
    expect(siguienteTrasSerie(series, 4, hechas(1, 3, 4))?.SerieId).toBe(2);
  });
  it('última serie sin siguiente: null', () => {
    expect(siguienteTrasSerie(series, 4, hechas(1, 2, 3, 4))).toBeNull();
  });
});

/** Plugin falso que registra las llamadas y permite simular eventos nativos */
const crearFake = () => {
  const llamadas: Array<[string, unknown?]> = [];
  let estado: EstadoNativo = { ...ESTADO_NATIVO_VACIO };
  let oyenteCambio: ((e: EstadoNativo) => void) | null = null;
  let oyenteResume: (() => void) | null = null;
  let permisos: Record<string, unknown> = { notificacionesActivas: true, finCanalActivo: true };
  const plugin = {
    iniciar: async (o: unknown) => { llamadas.push(['iniciar', o]); return permisos; },
    quitarAvisoFin: async () => { llamadas.push(['quitarAvisoFin']); },
    probarSonido: async (o: unknown) => { llamadas.push(['probarSonido', o]); return { sonido: (o as { sonido: string }).sonido, reproducido: true }; },
    guardarSonido: async (o: unknown) => { llamadas.push(['guardarSonido', o]); return permisos; },
    pausar: async (o: unknown) => { llamadas.push(['pausar', o]); },
    reanudar: async (o: unknown) => { llamadas.push(['reanudar', o]); },
    ajustar: async (o: unknown) => { llamadas.push(['ajustar', o]); },
    cerrar: async () => { llamadas.push(['cerrar']); },
    estado: async () => estado,
    permisos: async () => permisos,
    solicitarPermisos: async () => { llamadas.push(['solicitarPermisos']); permisos = { notificacionesActivas: true, finCanalActivo: true }; return permisos; },
    actualizarProxima: async (o: unknown) => { llamadas.push(['actualizarProxima', o]); },
    limpiarUsuario: async () => { llamadas.push(['limpiarUsuario']); },
    ordenesHecha: async () => ({ ordenes: [] }),
    confirmarHecha: async (o: unknown) => { llamadas.push(['confirmarHecha', o]); },
    addListener: async (ev: string, cb: any) => {
      if (ev !== 'cambio') return { remove: async () => {} };
      oyenteCambio = cb as (e: EstadoNativo) => void;
      return { remove: async () => { oyenteCambio = null; } };
    },
  };
  const aviso: AvisoDescanso = crearAvisoNativo(plugin, async (cb) => {
    oyenteResume = cb;
    return () => { oyenteResume = null; };
  });
  return {
    aviso, llamadas,
    ponerPermisos: (p: Record<string, unknown>) => { permisos = p; },
    ponerEstado: (e: EstadoNativo) => { estado = e; },
    emitirCambio: (e: EstadoNativo) => { estado = e; oyenteCambio?.(e); },
    volverAPrimerPlano: () => oyenteResume?.(),
  };
};

describe('useRestTimer con plugin nativo falso', () => {
  let fake: ReturnType<typeof crearFake>;
  const rt = useRestTimer();

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T0);
    fake = crearFake();
    await rt.setHabilitado(true);
    rt.cerrar();
    await nextTick();
    await activarAvisoNativo(fake.aviso);
    fake.llamadas.length = 0;
  });
  afterEach(async () => {
    rt.cerrar();
    await nextTick();
    await activarAvisoNativo(null);
    vi.useRealTimers();
  });

  it('marca el aviso nativo como activo y la web no', async () => {
    expect(avisoNativoActivo()).toBe(true);
    await activarAvisoNativo(avisoDescansoWeb);
    expect(avisoNativoActivo()).toBe(false);
  });

  it('la serie próxima viaja al iniciar y se actualiza sin repetir; un descanso manual usa la última conocida', async () => {
    const p = { serieId: 5, entrenoId: 1, ejercicio: 'Press banca', texto: '64 kg × 58 m', contador: '24/25' };
    empujarProxima(p);
    empujarProxima({ ...p });
    expect(fake.llamadas).toEqual([['actualizarProxima', { proxima: p }]]); // la repetida no se vuelve a enviar
    fake.llamadas.length = 0;
    rt.iniciar(60); // manual, sin info
    await nextTick();
    expect(fake.llamadas[0]).toMatchObject(['iniciar', { proxima: p, ejercicio: 'Press banca' }]);
    fake.llamadas.length = 0;
    const q = { ...p, serieId: 6, contador: '25/25' };
    rt.iniciar(60, { ejercicio: 'Press banca', proxima: q });
    await nextTick();
    expect(fake.llamadas[0]).toMatchObject(['iniciar', { proxima: q }]);
    fake.llamadas.length = 0;
    empujarProxima(null); // era la última
    expect(fake.llamadas).toEqual([['actualizarProxima', { proxima: null }]]);
  });

  it('sin descanso, un entreno de otro día no pisa ni borra la serie próxima de hoy', () => {
    const hoy = { serieId: 5, entrenoId: 1, ejercicio: 'Press banca', texto: '64 kg × 58 m', contador: '24/25' };
    empujarProxima(hoy, 1, true);
    fake.llamadas.length = 0;
    empujarProxima({ ...hoy, entrenoId: 2, serieId: 99 }, 2, false); // consultar un entreno antiguo
    empujarProxima(null, 2, false); // y uno antiguo ya completo
    expect(fake.llamadas).toEqual([]);
    empujarProxima({ ...hoy, serieId: 6 }, 1, false); // el dueño actual sí, aunque no sea de hoy
    expect(fake.llamadas).toEqual([['actualizarProxima', { proxima: { ...hoy, serieId: 6 } }]]);
  });

  it('sin dueño reciente, un entreno antiguo no empuja nada', () => {
    empujarProxima(null, undefined, true); // sin dueño
    fake.llamadas.length = 0;
    empujarProxima({ serieId: 9, entrenoId: 3, ejercicio: 'x', texto: 'y', contador: '1/2' }, 3, false);
    expect(fake.llamadas).toEqual([]);
  });

  it('«completado» solo viaja cuando JS lo dice, y cierra sesión olvida lo enviado', () => {
    const p = { serieId: 5, entrenoId: 1, ejercicio: 'Press banca', texto: '64 kg × 58 m', contador: '24/25' };
    empujarProxima(p, 1, true);
    fake.llamadas.length = 0;
    empujarProxima(null, 1, true, true);
    expect(fake.llamadas).toEqual([['actualizarProxima', { proxima: null, completado: true }]]);
    fake.llamadas.length = 0;
    empujarProxima(p, 1, true);
    limpiarUsuarioNativo(); // cierre de sesión: lo recordado se olvida y la misma serie se vuelve a enviar
    empujarProxima(p, 1, true);
    expect(fake.llamadas.filter(l => l[0] === 'actualizarProxima')).toHaveLength(2);
  });

  it('con un descanso en marcha, otro entreno no pisa ni borra la serie próxima', async () => {
    const p = { serieId: 5, entrenoId: 1, ejercicio: 'Press banca', texto: '64 kg × 58 m', contador: '24/25' };
    rt.iniciar(60, { ejercicio: 'Press banca', proxima: p });
    await nextTick();
    fake.llamadas.length = 0;
    empujarProxima({ ...p, entrenoId: 2, serieId: 99 }); // un entreno histórico abierto para consultar
    empujarProxima(null, 2);
    expect(fake.llamadas).toEqual([]);
    empujarProxima({ ...p, serieId: 6, contador: '25/25' }); // el dueño sí puede
    expect(fake.llamadas).toEqual([['actualizarProxima', { proxima: { ...p, serieId: 6, contador: '25/25' } }]]);
    empujarProxima(null, 1);
    expect(fake.llamadas.length).toBe(2);
  });

  it('iniciar envía fin, total, ejercicio y serie siguiente; ajustar, pausar, reanudar y cerrar se traducen', async () => {
    rt.setSonido('notificacion');
    fake.llamadas.length = 0; // el guardado inmediato del sonido tiene su propio test
    rt.iniciar(90, { ejercicio: 'Press banca', siguiente: 'Serie 3 · 82,5 kg × 8 reps' });
    await nextTick();
    expect(fake.llamadas).toEqual([['iniciar', {
      finMs: T0 + 90_000, totalMs: 90_000, ejercicio: 'Press banca', siguiente: 'Serie 3 · 82,5 kg × 8 reps', proxima: null, sonido: 'notificacion',
    }]]);

    fake.llamadas.length = 0;
    rt.estado.value = ajustarEstado(rt.estado.value!, 15_000, T0);
    await nextTick();
    expect(fake.llamadas).toEqual([['ajustar', { deltaMs: 15_000 }]]);

    fake.llamadas.length = 0;
    vi.setSystemTime(T0 + 10_000);
    rt.estado.value = pausarEstado(rt.estado.value!, T0 + 10_000);
    await nextTick();
    expect(fake.llamadas).toEqual([['pausar', { restanteMs: 95_000 }]]);

    fake.llamadas.length = 0;
    rt.estado.value = reanudarEstado(rt.estado.value!, T0 + 20_000);
    await nextTick();
    expect(fake.llamadas).toEqual([['reanudar', { finMs: T0 + 115_000 }]]);

    fake.llamadas.length = 0;
    rt.cerrar();
    await nextTick();
    expect(fake.llamadas).toEqual([['cerrar']]);
    rt.setSonido('alarma');
  });

  it('elegir sonido lo guarda en nativo al momento y aplica los permisos de ese canal', async () => {
    fake.llamadas.length = 0;
    fake.ponerPermisos({ notificacionesActivas: true, finCanalActivo: false });
    rt.setSonido('tap');
    await new Promise((r) => setTimeout(r, 0));
    expect(fake.llamadas).toEqual([['guardarSonido', { sonido: 'tap' }]]);
    expect(rt.notificacionesOk.value).toBe(false);
    fake.ponerPermisos({ notificacionesActivas: true, finCanalActivo: true });
    rt.setSonido('alarma');
    await new Promise((r) => setTimeout(r, 0));
    expect(rt.notificacionesOk.value).toBe(true);
  });

  it('un cambio nativo (+15 s en la notificación) se refleja sin devolver eco', async () => {
    rt.iniciar(60);
    await nextTick();
    fake.llamadas.length = 0;
    const e = rt.estado.value!;
    fake.emitirCambio({ activo: true, totalMs: 75_000, finMs: e.finMs! + 15_000, pausadoMs: null });
    await nextTick();
    expect(rt.estado.value).toMatchObject({ totalMs: 75_000, finMs: T0 + 75_000 });
    expect(fake.llamadas).toEqual([]);
  });

  it('al volver a primer plano lee estado(): ajuste, pausa y cierre desde la notificación', async () => {
    rt.iniciar(60);
    await nextTick();
    fake.llamadas.length = 0;

    fake.ponerEstado({ activo: true, totalMs: 60_000, finMs: null, pausadoMs: 33_000 });
    fake.volverAPrimerPlano();
    await vi.waitFor(() => expect(rt.estado.value?.pausadoMs).toBe(33_000));
    expect(fake.llamadas).toEqual([]);

    fake.ponerEstado({ ...ESTADO_NATIVO_VACIO });
    fake.volverAPrimerPlano();
    await vi.waitFor(() => expect(rt.estado.value).toBeNull());
    await nextTick();
    expect(fake.llamadas).toEqual([]); // ya está cerrado en nativo: no se le devuelve el cierre
  });

  it('si nativo ya avisó del fin, el autocierre de la UI no le envía cerrar (el aviso de fin sigue sonando)', async () => {
    rt.iniciar(15);
    await nextTick();
    vi.setSystemTime(T0 + 16_000);
    fake.ponerEstado({ ...ESTADO_NATIVO_VACIO });
    fake.volverAPrimerPlano();
    await new Promise((r) => setTimeout(r, 0));
    expect(rt.estado.value).not.toBeNull();
    fake.llamadas.length = 0;
    rt.ocultarTrasFin();
    await nextTick();
    expect(fake.llamadas.some((l) => l[0] === 'cerrar')).toBe(false);
  });

  it('si JS termina antes que nativo, el autocierre no cancela la alarma (nada de cerrar)', async () => {
    rt.iniciar(15);
    await nextTick();
    fake.llamadas.length = 0;
    vi.setSystemTime(T0 + 15_100);
    rt.ocultarTrasFin();
    await nextTick();
    expect(rt.estado.value).toBeNull();
    expect(fake.llamadas.some((l) => l[0] === 'cerrar')).toBe(false);
    // Con la app a la vista el aviso de fin no se retira al instante (se programa a los QUITAR_FIN_VISIBLE_MS)
    expect(fake.llamadas.some((l) => l[0] === 'quitarAvisoFin')).toBe(false);
  });

  it('el cierre del usuario tras el fin nativo sí retira el aviso de fin, sin cerrar ni cancelar la alarma', async () => {
    rt.iniciar(15);
    await nextTick();
    vi.setSystemTime(T0 + 16_000);
    fake.ponerEstado({ ...ESTADO_NATIVO_VACIO });
    fake.volverAPrimerPlano();
    await new Promise((r) => setTimeout(r, 0));
    fake.llamadas.length = 0;
    rt.cerrar();
    await nextTick();
    expect(fake.llamadas).toEqual([['quitarAvisoFin']]);
  });

  describe('retirada del aviso de fin con la app a la vista (QUITAR_FIN_VISIBLE_MS)', () => {
    /** Termina el descanso en JS (sin que nativo haya avisado) con los temporizadores bajo control */
    const terminarEnJs = async () => {
      vi.useRealTimers(); // el beforeEach solo falsea Date: se reinstala con los temporizadores
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      vi.setSystemTime(T0);
      rt.iniciar(15);
      await nextTick();
      fake.llamadas.length = 0;
      vi.setSystemTime(T0 + 15_100);
      rt.ocultarTrasFin();
    };
    const quitadas = () => fake.llamadas.filter((l) => l[0] === 'quitarAvisoFin').length;

    it('se envía quitarAvisoFin a los 15 s, ni antes ni dos veces', async () => {
      await terminarEnJs();
      vi.advanceTimersByTime(QUITAR_FIN_VISIBLE_MS - 1);
      expect(quitadas()).toBe(0);
      vi.advanceTimersByTime(1);
      expect(quitadas()).toBe(1);
      vi.advanceTimersByTime(60_000);
      expect(quitadas()).toBe(1);
    });

    it('iniciar un descanso nuevo cancela la retirada pendiente', async () => {
      await terminarEnJs();
      vi.advanceTimersByTime(5_000);
      rt.iniciar(60);
      await nextTick();
      vi.advanceTimersByTime(QUITAR_FIN_VISIBLE_MS * 2);
      expect(quitadas()).toBe(0);
    });

    it('cerrar retira el aviso una sola vez (la retirada diferida se cancela)', async () => {
      await terminarEnJs();
      vi.advanceTimersByTime(5_000);
      rt.cerrar();
      await nextTick();
      expect(quitadas()).toBe(1);
      vi.advanceTimersByTime(QUITAR_FIN_VISIBLE_MS * 2);
      expect(quitadas()).toBe(1);
    });

    it('con la app oculta no se programa la retirada (el aviso se queda)', async () => {
      vi.stubGlobal('document', { visibilityState: 'hidden' });
      try {
        await terminarEnJs();
        vi.advanceTimersByTime(QUITAR_FIN_VISIBLE_MS * 4);
        expect(quitadas()).toBe(0);
      } finally { vi.unstubAllGlobals(); }
    });
  });

  it('con notificaciones denegadas la web conserva su propio aviso; al concederlas lo cede al nativo', async () => {
    expect(avisoNativoActivo()).toBe(true);
    fake.ponerPermisos({ notificacionesActivas: false, finCanalActivo: true });
    rt.iniciar(60);
    await nextTick();
    await vi.waitFor(() => expect(rt.notificacionesOk.value).toBe(false));
    expect(avisoNativoActivo()).toBe(false);

    await rt.solicitarPermisosNativos();
    expect(fake.llamadas.some((l) => l[0] === 'solicitarPermisos')).toBe(true);
    expect(rt.notificacionesOk.value).toBe(true);
    expect(avisoNativoActivo()).toBe(true);
  });

  it('con el canal de fin silenciado también se mantiene el aviso web, y al volver a primer plano se refresca', async () => {
    fake.ponerPermisos({ notificacionesActivas: true, finCanalActivo: false });
    fake.volverAPrimerPlano();
    await vi.waitFor(() => expect(avisoNativoActivo()).toBe(false));
    fake.ponerPermisos({ notificacionesActivas: true, finCanalActivo: true });
    fake.volverAPrimerPlano();
    await vi.waitFor(() => expect(avisoNativoActivo()).toBe(true));
  });

  it('si el plugin falla al iniciar, la web vuelve a avisar por su cuenta y el temporizador no se cierra por «no hay nada nativo»', async () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {}); // el fallo es el esperado: se comprueba en vez de ensuciar la salida
    try {
      const roto = crearFake();
      roto.aviso.iniciar = async () => { throw new Error('boom'); };
      await activarAvisoNativo(roto.aviso);
      rt.iniciar(60);
      await nextTick();
      await new Promise((r) => setTimeout(r, 0));
      expect(avisoNativoActivo()).toBe(false);
      expect(aviso).toHaveBeenCalledWith(expect.stringContaining('falló iniciar'), expect.objectContaining({ message: 'boom' }));
      roto.volverAPrimerPlano();
      await new Promise((r) => setTimeout(r, 0));
      expect(rt.estado.value).not.toBeNull();
    } finally { aviso.mockRestore(); }
  });
});
