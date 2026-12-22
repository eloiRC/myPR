import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  normalizarEstadoPlan, normalizarPropuesta, cargarPlan, confirmarPropuesta, descartarPropuesta, guardarCachePlan, leerCachePlan,
  textoActualizado, estadoVolumen, etiquetaVolumen, textoObjetivoEje, geometriaBarra, resumenPortada, textoHyrox, etiquetaSemana, textoRango, fechaConDia,
  CLAVE_CACHE_PLAN, rotuloSesionSugerida, fechaLocalHoy, type Propuesta,
} from '../utils/bloque';
import { usePlan, reiniciarPlan } from '../composables/usePlan';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const RAW = {
  disponible: true,
  bloque: {
    id: 4, nombre: 'Base Hyrox invierno', objetivo: 'hyrox', estado: 'activo', fechaInicio: '2027-01-04', fechaFin: '2027-02-14', diasSemana: 3,
    hyrox: { fecha: '2099-03-14', categoria: 'Open' }, version: 2, notas: null, fase: 'en_curso', semanaActual: 3, totalSemanas: 6,
    sesiones: [
      { clave: 'T', nombre: 'Torso', grupos: [{ id: 1, nombre: 'Pectoral' }], ejes: [] },
      { clave: 'H', nombre: 'Hyrox', grupos: [], ejes: [] },
    ],
    semanas: [
      { n: 1, lunes: '2027-01-04', tipo: 'acumulacion', rir: 3, factorVolumen: 1, nota: null, volumen: [] },
      { n: 2, lunes: '2027-01-11', tipo: 'acumulacion', rir: 2, factorVolumen: 1.1, nota: null, volumen: [] },
      { n: 3, lunes: '2027-01-18', tipo: 'acumulacion', rir: 2, factorVolumen: 1.2, nota: 'x', volumen: [] },
      { n: 6, lunes: '2027-02-08', tipo: 'descarga', rir: 4, factorVolumen: 0.5, nota: null, volumen: [] },
    ],
  },
  estaSemana: {
    fase: 'en_curso', semana: 3, tipo: 'acumulacion', diasQuedan: 4, sesionesHechas: 1, sesionesPrevistas: 3,
    hechas: [{ entrenoId: 55, fecha: '2027-01-18', sesion: 'H', nombre: 'Hyrox', inferida: false, ajuste: { tipo: 'menos_volumen', motivo: 'cansado' } }],
    pendientes: ['T'], omitidas: [],
    volumen: [{ grupoId: 1, grupo: 'Pectoral', hecho: 6, min: 10, max: 12 }, { grupoId: 2, grupo: '', hecho: 1, min: 1, max: 1 }],
    senales: ['Fatiga acumulada: valora una semana de descarga.'], diasSinEntrenar: 2,
  },
  hoyToca: {
    sesion: 'T', nombre: 'Torso', motivo: 'Pendiente', extra: false, semana: 3, rir: 2,
    ejes: [{ exerciseId: 3, nombre: 'Press banca', rango: { min: 6, max: 8 }, series: [{ kg: 80, reps: 8 }, { kg: 80, reps: 8 }, { kg: 80, reps: 7 }], cansado: [{ kg: 80, reps: 8 }], rirObjetivo: 2, tipo: 'doble' },
      { exerciseId: 9, nombre: 'Remo nuevo', rango: { min: 8, max: 10 }, series: [], cansado: [], rirObjetivo: 2, tipo: 'doble' }],
    presupuesto: [], alternativas: [{ sesion: 'P', nombre: 'Pierna', motivo: 'fresca' }], noRecomendables: [],
  },
  cumplimiento: {
    semanas: [{ n: 1, hechas: 3, previstas: 3, pct: 100, volumenPct: 90, exceso: [] }, { n: 2, hechas: 2, previstas: 3, pct: 67, volumenPct: null, exceso: [] }],
    sesionesPct: 90, volumenPct: 80, ejes: { evaluados: 4, cumplen: 3, progresan: 3, total: 5, detalle: [] },
  },
  cambios: [{ proposalId: 9, fecha: 1_736_000_000, tipo: 'cambiar', resumen: 'Semana 4: acumulación → descarga', motivo: 'fatiga' }],
  propuestaPendiente: { proposalId: 12, tipo: 'cambiar', resumen: 'Cambio\nlinea 2', avisos: ['Aviso', '', 5], motivo: 'x', jobId: 'job-1', createdAt: 1_736_100_000 },
  hoy: '2027-01-20',
};

describe('normalizarEstadoPlan', () => {
  it('lee un bloque completo con sus secciones', () => {
    const e = normalizarEstadoPlan(RAW);
    expect(e.disponible).toBe(true);
    const b = e.bloque!;
    expect(b.nombre).toBe('Base Hyrox invierno');
    expect(b.fase).toBe('en_curso');
    expect(b.semanas).toHaveLength(4);
    expect(b.hyrox).toMatchObject({ fecha: '2099-03-14', categoria: 'Open' });
    expect(b.hyrox?.semanasRestantes).toBeGreaterThan(0);
    expect(b.semanas[0]).toMatchObject({ sesionesHechas: 3, sesionesPrevistas: 3 });
    expect(b.semanas[1]).toMatchObject({ sesionesHechas: 2, sesionesPrevistas: 3 });
    expect(b.estaSemana?.volumen).toHaveLength(1); // el grupo sin nombre se descarta
    expect(b.estaSemana).toMatchObject({ n: 3, hechas: 1, previstas: 3, rir: 2, senales: ['Fatiga acumulada: valora una semana de descarga.'] });
    expect(b.estaSemana?.sesiones.map(s => [s.clave, s.nombre, s.hecha])).toEqual([['H', 'Hyrox', true], ['T', 'Torso', false]]);
    expect(b.estaSemana?.sesiones[0]).toMatchObject({ entrenoId: 55, fecha: '2027-01-18', ajuste: 'menos volumen (cansado)' });
    expect(b.hoy?.ejes[0]).toEqual({ nombre: 'Press banca', objetivo: '80 kg × 8, 8, 7 · RIR 2' });
    expect(b.hoy?.ejes[1]).toEqual({ nombre: 'Remo nuevo', objetivo: 'Calibra con una serie ligera' });
    expect(b.hoy?.clave).toBe('T');
    expect(b.hoy?.nombre).toBe('Torso');
    expect(b.hoy?.alternativa?.nombre).toBe('Pierna');
    expect(b.cumplimiento).toEqual({ sesiones: 90, volumen: 80, ejes: { suben: 3, total: 5 } });
    expect(b.cambios).toHaveLength(1);
    expect(b.cambios[0].fecha).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(e.propuesta?.creadaEn).toBe(1_736_100_000);
    expect(e.propuesta?.proposalId).toBe(12);
    expect(e.propuesta?.avisos).toEqual(['Aviso']);
    expect(e.propuesta?.jobId).toBe('job-1');
  });

  it('disponible:false, basura o sin bloque dan «sin plan» sin lanzar', () => {
    expect(normalizarEstadoPlan({ bloque: null, disponible: false }).disponible).toBe(false);
    expect(normalizarEstadoPlan(null).bloque).toBeNull();
    expect(normalizarEstadoPlan('x').bloque).toBeNull();
    expect(normalizarEstadoPlan([1]).bloque).toBeNull();
    const vacio = normalizarEstadoPlan({ bloque: null });
    expect(vacio).toEqual({ disponible: true, bloque: null, propuesta: null });
    expect(normalizarEstadoPlan({ bloque: { nombre: 5, semanas: 'x' } }).bloque).toBeNull();
  });

  it('un bloque mínimo se rellena con valores neutros', () => {
    const b = normalizarEstadoPlan({ bloque: { nombre: 'B', semanas: [{ n: 1, tipo: 'rara', lunes: 'mal' }] } }).bloque!;
    expect(b.semanas[0]).toMatchObject({ n: 1, tipo: null, lunes: '' });
    expect(b.estaSemana).toBeNull();
    expect(b.hoy).toBeNull();
    expect(b.cumplimiento).toBeNull();
    expect(b.cambios).toEqual([]);
  });

  it('fase del servidor: previo = próximo; terminado y en_curso tal cual', () => {
    const f = (fase: string, semanaActual: number | null) => normalizarEstadoPlan({ bloque: { nombre: 'B', fase, semanaActual, totalSemanas: 4 } }).bloque!;
    expect(f('previo', null)).toMatchObject({ fase: 'proximo', semanaActual: 0 });
    expect(f('en_curso', 2).fase).toBe('en_curso');
    expect(f('terminado', null).fase).toBe('terminado');
  });

  it('propuesta: tipo desconocido = cambiar; sin id = ninguna', () => {
    expect(normalizarPropuesta({ proposalId: 1, tipo: 'x' })?.tipo).toBe('cambiar');
    expect(normalizarPropuesta({ tipo: 'crear' })).toBeNull();
    expect(normalizarPropuesta(null)).toBeNull();
  });
});

describe('«Hoy toca» / «Siguiente entreno»', () => {
  const conHoy = (hoyToca: Record<string, unknown>, hechas: unknown[]) => normalizarEstadoPlan({ ...RAW, hoyToca: { ...RAW.hoyToca, ...hoyToca }, estaSemana: { ...RAW.estaSemana, hechas } });
  const hechaHoy = { entrenoId: 60, fecha: fechaLocalHoy(), sesion: 'H', nombre: 'Hyrox', inferida: false, ajuste: null };

  it('sin entreno hoy: «Hoy toca»', () => {
    const b = normalizarEstadoPlan(RAW).bloque!;
    expect(b.hoy?.yaEntrenadoHoy).toBe(false);
    expect(rotuloSesionSugerida(b.hoy)).toBe('Hoy toca');
    expect(rotuloSesionSugerida(null)).toBe('Hoy toca');
  });

  it('el servidor lo dice con yaEntrenadoHoy: «Siguiente entreno»', () => {
    const b = conHoy({ yaEntrenadoHoy: true }, []).bloque!;
    expect(rotuloSesionSugerida(b.hoy)).toBe('Siguiente entreno');
  });

  it('Worker anterior (sin el campo): se deduce de una sesión hecha con fecha de hoy', () => {
    expect(rotuloSesionSugerida(conHoy({}, [hechaHoy]).bloque!.hoy)).toBe('Siguiente entreno');
    expect(rotuloSesionSugerida(conHoy({}, [{ ...hechaHoy, fecha: '2000-01-01' }]).bloque!.hoy)).toBe('Hoy toca');
  });

  it('si el servidor dice explícitamente false, manda el servidor', () => {
    expect(rotuloSesionSugerida(conHoy({ yaEntrenadoHoy: false }, [hechaHoy]).bloque!.hoy)).toBe('Hoy toca');
  });
});

describe('formato', () => {
  it('texto del objetivo de un eje', () => {
    expect(textoObjetivoEje([])).toBe('Calibra con una serie ligera');
    expect(textoObjetivoEje([{ kg: 82.5, reps: 8 }, { kg: 82.5, reps: 6 }])).toBe('82,5 kg × 8, 6');
    expect(textoObjetivoEje([{ kg: 0, reps: 12 }, { kg: 0, reps: 10 }])).toBe('12, 10');
    expect(textoObjetivoEje([{ kg: 80, reps: 8 }, { kg: 75, reps: 8 }])).toBe('80 kg × 8 · 75 kg × 8');
  });

  it('estado y etiqueta del volumen: nunca solo color', () => {
    expect(estadoVolumen({ hecho: 6, min: 10, max: 12 })).toBe('bajo');
    expect(estadoVolumen({ hecho: 10, min: 10, max: 12 })).toBe('rango');
    expect(estadoVolumen({ hecho: 12, min: 10, max: 12 })).toBe('rango');
    expect(estadoVolumen({ hecho: 16, min: 10, max: 12 })).toBe('exceso');
    expect(etiquetaVolumen({ grupoId: 1, nombre: 'Pectoral', hecho: 6, min: 10, max: 12 })).toBe('Pectoral: 6 series de un objetivo de 10 a 12');
    expect(etiquetaVolumen({ grupoId: 1, nombre: 'Femoral', hecho: 1, min: 8, max: 8 })).toBe('Femoral: 1 serie de un objetivo de 8');
    expect(etiquetaVolumen({ grupoId: 1, nombre: 'Pecho', hecho: 16, min: 10, max: 12 })).toContain('por encima del objetivo');
    expect(textoRango(10, 12)).toBe('10-12');
    expect(textoRango(8, 8)).toBe('8');
  });

  it('geometría de la barra acotada a 0-100', () => {
    const g = geometriaBarra({ hecho: 6, min: 10, max: 12 });
    expect(g.hecho).toBeLessThan(g.desde);
    expect(g.desde).toBeLessThan(g.hasta);
    expect(geometriaBarra({ hecho: 100, min: 10, max: 12 }).hecho).toBe(100);
    expect(geometriaBarra({ hecho: 0, min: 0, max: 0 })).toEqual({ hecho: 0, desde: 0, hasta: 0 });
  });

  it('tarjeta de la portada en cada estado', () => {
    expect(resumenPortada(null)).toMatchObject({ estado: 'sin_plan', titulo: 'Sin plan' });
    expect(resumenPortada({ disponible: false, bloque: null, propuesta: null }).detalle).toBe('Crea uno con el entrenador');
    const conBloque = normalizarEstadoPlan(RAW);
    expect(resumenPortada(conBloque).detalle).toBe('Semana 3 de 6 · Acumulación · 1 de 3 sesiones');
    expect(resumenPortada({ ...conBloque, bloque: null }).estado).toBe('propuesta');
    const proximo = normalizarEstadoPlan({ bloque: { nombre: 'B', fase: 'previo', semanaActual: null, totalSemanas: 4, fechaInicio: '2027-01-04' } });
    expect(resumenPortada(proximo, '2027-01-01')).toMatchObject({ estado: 'proximo', detalle: 'Empieza el lun 4 ene' });
    const fin = normalizarEstadoPlan({ bloque: { nombre: 'B', fase: 'terminado', semanaActual: null, totalSemanas: 4 } });
    expect(resumenPortada(fin).estado).toBe('terminado');
  });

  it('textos de Hyrox, semanas y fechas', () => {
    expect(textoHyrox({ fecha: '2027-03-14', categoria: 'Open', semanasRestantes: 12 }, '2027-01-01')).toBe('Hyrox 14 mar · Open · faltan 12 semanas');
    expect(textoHyrox({ fecha: '2027-03-14', categoria: '', semanasRestantes: null }, '2026-12-22')).toBe('Hyrox 14 mar 2027');
    expect(textoHyrox({ fecha: '2027-03-14', categoria: '', semanasRestantes: null }, '2027-01-01')).toBe('Hyrox 14 mar');
    const b = normalizarEstadoPlan(RAW).bloque!;
    expect(etiquetaSemana(b.semanas[1], 3)).toBe('Semana 2, Acumulación, RIR 2, 2 de 3 sesiones');
    expect(etiquetaSemana(b.semanas[2], 3)).toContain('semana actual');
    expect(fechaConDia('2027-01-04', '2027-01-01')).toBe('lun 4 ene');
    expect(fechaConDia('2027-01-04', '2026-12-22')).toBe('lun 4 ene 2027');
  });

  it('textoActualizado', () => {
    const t = 1_000_000_000_000;
    expect(textoActualizado(t, t + 30_000)).toBe('hace un momento');
    expect(textoActualizado(t, t + 10 * 60_000)).toBe('hace 10 min');
    expect(textoActualizado(t, t + 2 * 3_600_000)).toBe('hace 2 h');
    expect(textoActualizado(t, t + 26 * 3_600_000)).toBe('hace 1 día');
    expect(textoActualizado(t, t + 72 * 3_600_000)).toBe('hace 3 días');
  });
});

describe('red y caché', () => {
  beforeEach(() => { localStorage.clear(); localStorage.setItem('token', 'tok'); reiniciarPlan(); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('pide el plan por GET con la zona horaria', async () => {
    const f = vi.fn().mockResolvedValue(json(200, RAW));
    vi.stubGlobal('fetch', f);
    const r = await cargarPlan();
    expect(r.tipo).toBe('ok');
    expect(f.mock.calls[0][0]).toMatch(/\/api\/block\?tzOffsetMin=-?\d+$/);
    expect(f.mock.calls[0][1].method).toBe('GET');
    expect(f.mock.calls[0][1].body).toBeUndefined();
  });

  it('404 y disponible:false degradan a «no disponible»; un 500 es error (nunca «sin plan»)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve(json(500, { error: 'no such table' }))));
    expect((await cargarPlan()).tipo).toBe('error');
    for (const resp of [json(404, { error: 'x' }), json(200, { disponible: false, bloque: null, estaSemana: null, hoyToca: null, cumplimiento: null, cambios: [], propuestaPendiente: null, hoy: '2027-01-20' })]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(resp));
      expect((await cargarPlan()).tipo).toBe('no_disponible');
    }
  });

  it('403 = sin acceso; sin red y timeout = sin_red; otro 4xx = error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(403, { error: 'no' })));
    expect((await cargarPlan()).tipo).toBe('sin_acceso');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fail')));
    expect((await cargarPlan()).tipo).toBe('sin_red');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(400, { error: 'x' })));
    expect((await cargarPlan()).tipo).toBe('error');
  });

  it('confirmar y descartar: cuerpo, mensajes y errores', async () => {
    const p: Propuesta = { proposalId: 12, tipo: 'crear', resumen: '', avisos: [], motivo: '', jobId: null, creadaEn: null };
    const f = vi.fn().mockImplementation(() => Promise.resolve(json(200, { ok: true, estado: 'aplicada', aplicada: true, yaAplicada: false, tipo: 'crear', resumen: 'r', mensaje: 'Bloque activado. r' })));
    vi.stubGlobal('fetch', f);
    expect(await confirmarPropuesta(p)).toEqual({ ok: true, mensaje: 'Bloque activado.' });
    expect(f.mock.calls[0][0]).toContain('/api/block/proposal/confirm');
    expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({ proposalId: 12 });
    expect((await descartarPropuesta({ ...p, tipo: 'cambiar' })).mensaje).toBe('Seguimos con el plan como estaba.');
    expect(f.mock.calls[1][0]).toContain('/api/block/proposal/discard');

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(409, { error: true, message: 'El bloque cambió desde la propuesta.' })));
    expect(await confirmarPropuesta(p)).toEqual({ ok: false, mensaje: 'El bloque cambió desde la propuesta.' });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('x')));
    expect((await confirmarPropuesta(p)).mensaje).toContain('Necesita conexión');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>', { status: 502 })));
    expect((await confirmarPropuesta(p)).mensaje).toBe('No se pudo aplicar la propuesta. Inténtalo de nuevo.');
  });

  it('borrar: quita el plan que se ve, y sin red tras borrar no reaparece', async () => {
    const f = vi.fn().mockImplementation(() => Promise.resolve(json(200, RAW)));
    vi.stubGlobal('fetch', f);
    const plan = usePlan();
    await plan.cargar();
    expect(plan.bloque.value?.id).toBe(4);

    f.mockImplementation((u: string) => Promise.resolve(u.includes('/delete') ? json(409, { error: true, message: 'El plan ha cambiado.' }) : json(200, RAW)));
    expect(await plan.borrar()).toEqual({ ok: false, mensaje: 'El plan ha cambiado.' });
    expect(plan.bloque.value?.id).toBe(4);

    f.mockImplementation((u: string) => (u.includes('/delete') ? Promise.resolve(json(200, { ok: true })) : Promise.reject(new TypeError('x'))));
    expect((await plan.borrar()).ok).toBe(true);
    expect(plan.bloque.value).toBeNull();
    expect(JSON.parse(f.mock.calls.find((c) => String(c[0]).includes('/delete'))![1].body)).toEqual({ blockId: 4 });
    expect(leerCachePlan()).toBeNull();
    expect((await plan.borrar()).ok).toBe(false);
  });

  it('borrar: una lectura anterior que termina después no resucita el plan, y «no disponible» no cuenta como borrado', async () => {
    const f = vi.fn().mockImplementation(() => Promise.resolve(json(200, RAW)));
    vi.stubGlobal('fetch', f);
    const plan = usePlan();
    await plan.cargar();
    f.mockImplementation((u: string) => (u.includes('/delete') ? Promise.resolve(json(500, { error: 'x' })) : Promise.resolve(json(404, { error: 'x' }))));
    expect((await plan.borrar()).ok).toBe(false);

    f.mockImplementation(() => Promise.resolve(json(200, RAW)));
    await plan.cargar();
    let soltar!: (r: Response) => void;
    let lecturas = 0;
    f.mockImplementation((u: string) => (u.includes('/delete') ? Promise.resolve(json(200, { ok: true })) : ++lecturas === 1 ? new Promise<Response>((r) => { soltar = r; }) : Promise.reject(new TypeError('x'))));
    const vieja = plan.cargar();
    const b = plan.borrar();
    await vi.waitFor(() => expect(plan.bloque.value).toBeNull());
    soltar(json(200, RAW));
    await vieja;
    expect((await b).ok).toBe(true);
    expect(plan.bloque.value).toBeNull();
    expect(leerCachePlan()).toBeNull();
  });

  it('borrar: si se pierde la respuesta pero el servidor borró el plan, cuenta como hecho', async () => {
    const f = vi.fn().mockImplementation(() => Promise.resolve(json(200, RAW)));
    vi.stubGlobal('fetch', f);
    const plan = usePlan();
    await plan.cargar();
    f.mockImplementation((u: string) => (u.includes('/delete') ? Promise.reject(new TypeError('x')) : Promise.resolve(json(200, { ...RAW, bloque: null }))));
    expect((await plan.borrar()).ok).toBe(true);
  });

  it('caché: guarda, lee y descarta lo corrupto', () => {
    expect(leerCachePlan()).toBeNull();
    guardarCachePlan(RAW, 123);
    expect(leerCachePlan()).toEqual({ guardadoEn: 123, raw: RAW });
    localStorage.setItem(CLAVE_CACHE_PLAN, '{no json');
    expect(leerCachePlan()).toBeNull();
    localStorage.setItem(CLAVE_CACHE_PLAN, JSON.stringify({ raw: 1 }));
    expect(leerCachePlan()).toBeNull();
  });

  it('usePlan: con red guarda; sin red enseña la caché; con 500 queda «sin plan» sin error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(200, RAW)));
    const plan = usePlan();
    await plan.cargar();
    expect(plan.bloque.value?.nombre).toBe('Base Hyrox invierno');
    expect(plan.desdeCache.value).toBe(false);
    expect(leerCachePlan()).not.toBeNull();

    // Reinicio de la app: sin red se pinta la última respuesta guardada
    reiniciarPlan();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('x')));
    const p2 = usePlan();
    expect(p2.desdeCache.value).toBe(true);
    expect(p2.bloque.value?.nombre).toBe('Base Hyrox invierno');
    await p2.cargar();
    expect(p2.sinRed.value).toBe(true);
    expect(p2.error.value).toBe('');
    expect(p2.bloque.value).not.toBeNull();

    // Un 500 con caché: se sigue viendo el bloque guardado, con error visible y «Reintentar» (nunca «sin plan»)
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve(json(500, { error: 'x' }))));
    await p2.cargar();
    expect(p2.bloque.value?.nombre).toBe('Base Hyrox invierno');
    expect(p2.error.value).not.toBe('');
    // El Worker aún no tiene la función (404): «sin plan», sin error
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve(json(404, { error: 'x' }))));
    await p2.cargar();
    expect(p2.bloque.value).toBeNull();
    expect(p2.error.value).toBe('');
    expect(p2.sinRed.value).toBe(false);
  });

  it('usePlan sin caché y con un 500: error + Reintentar, estado nulo', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve(json(500, { error: 'x' }))));
    const plan = usePlan();
    await plan.cargar();
    expect(plan.estado.value).toBeNull();
    expect(plan.error.value).not.toBe('');
  });

  it('usePlan sin caché y sin red: sin error rojo, solo sinRed', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('x')));
    const plan = usePlan();
    await plan.cargar();
    expect(plan.estado.value).toBeNull();
    expect(plan.sinRed.value).toBe(true);
    expect(plan.error.value).toBe('');
  });

  it('confirmar con 409 (el bloque cambió): mensaje tal cual y la propuesta sigue visible', async () => {
    const msg = 'El bloque cambió desde la propuesta; vuelve a proponer el cambio.';
    const f = vi.fn().mockImplementation(() => Promise.resolve(json(409, { error: true, message: msg })));
    vi.stubGlobal('fetch', f);
    const plan = usePlan();
    plan.estado.value = normalizarEstadoPlan(RAW);
    const r = await plan.confirmar(plan.propuesta.value!);
    expect(r).toEqual({ ok: false, mensaje: msg });
    expect(f).toHaveBeenCalledTimes(1);
    expect(plan.propuesta.value?.proposalId).toBe(12);
  });

  it('confirmar relee el plan al acabar', async () => {
    const p = normalizarPropuesta(RAW.propuestaPendiente)!;
    const f = vi.fn()
      .mockResolvedValueOnce(json(200, { ok: true }))
      .mockResolvedValueOnce(json(200, { bloque: null }));
    vi.stubGlobal('fetch', f);
    const plan = usePlan();
    const r = await plan.confirmar(p);
    expect(r.ok).toBe(true);
    expect(f).toHaveBeenCalledTimes(2);
    expect(String(f.mock.calls[1][0])).toContain('/api/block?');
    expect(plan.propuesta.value).toBeNull();
  });
});
