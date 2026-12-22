import { describe, it, expect, beforeEach } from 'vitest';
import {
  diferenciaTexto, diferenciaToneladasTexto, toneladasDisplay, minutosDe, textoCobertura, anuncioDeRango, nombreSeleccion,
  planCalendario, semanasDeRango, claveCache, leerCopia, guardarCopia, copiasGuardadas, seleccionDeClave, textoActualizado, MAX_COPIAS,
  esRespuestaEstadisticas, mejoraTexto, filasRecordsRango, filasRecordsSiempre, filtrarFilas, tiposPresentes, textoPrimeras,
  gruposPorModo, ejerciciosDeGrupo, mediaSemanalTexto, peticionDeRango,
} from '../utils/estadisticas';
import { respuestaEjemplo } from './fixtures/estadisticas';

class Mem implements Storage {
  d = new Map<string, string>(); lleno = false;
  get length() { return this.d.size; }
  clear() { this.d.clear(); } key(i: number) { return [...this.d.keys()][i] ?? null; }
  getItem(k: string) { return this.d.get(k) ?? null; } removeItem(k: string) { this.d.delete(k); }
  setItem(k: string, v: string) { if (this.lleno) throw new Error('QuotaExceededError'); this.d.set(k, v); }
}

describe('cifras', () => {
  it('diferencias neutras', () => {
    expect(diferenciaTexto(14, 12)).toBe('+2 que antes');
    expect(diferenciaTexto(212, 220)).toBe('−8 que antes');
    expect(diferenciaTexto(5, 5)).toBe('Igual que antes');
    expect(diferenciaToneladasTexto(78300, 74200)).toBe('+4,1 t que antes');
    expect(diferenciaToneladasTexto(1000, 1010)).toBe('Igual que antes');
  });
  it('formatos', () => {
    expect(toneladasDisplay(78300)).toBe('78.3');
    expect(minutosDe(3720)).toBe(62);
    expect(minutosDe(10)).toBe(1);
    expect(textoCobertura(9, 14)).toBe('9 de 14 medidas');
    expect(anuncioDeRango('Últimos 90 días', { sesiones: 38, series: 590 })).toBe('Últimos 90 días: 38 sesiones, 590 series');
    expect(anuncioDeRango('x', { sesiones: 1, series: 1 })).toBe('x: 1 sesión, 1 serie');
  });
  it('nombre de la selección', () => {
    expect(nombreSeleccion({ preset: '90d' }, { desde: 'a', hasta: 'b' }, '2026-12-21')).toBe('Últimos 90 días');
    expect(nombreSeleccion({ preset: 'personalizado', desde: '2026-11-01', hasta: '2026-11-20' }, { desde: '2026-11-01', hasta: '2026-11-20' }, '2026-12-21')).toBe('1 nov a 20 nov');
  });
});

describe('planCalendario (§3.4)', () => {
  const hoy = '2026-12-21'; // lunes
  const plan = (desde: string | null, p: string | null = '2025-02-20') => planCalendario({ desde, hasta: hoy }, p);
  it('7 y 30 días: 12 columnas que acaban en la semana de hasta', () => {
    expect(plan('2026-12-15')).toMatchObject({ anual: false, semanas: 12, ancho: false, fin: hoy });
    expect(plan('2026-11-22')).toMatchObject({ anual: false, semanas: 12, ancho: false });
  });
  it('90 días: 13 a 16 semanas, repartidas', () => {
    const p = plan('2026-09-23');
    expect(semanasDeRango('2026-09-23', hoy)).toBe(14);
    expect(p).toMatchObject({ anual: false, semanas: 14, ancho: false });
  });
  it('1 año: celdas fijas con scroll (53 semanas como máximo)', () => {
    const p = plan('2025-12-22');
    expect(p).toMatchObject({ anual: false, semanas: 53, ancho: true });
  });
  it('más de 53 semanas y «Todo»: una vista por año', () => {
    expect(plan('2025-10-01').anual).toBe(true);
    const todo = plan(null);
    expect(todo).toMatchObject({ anual: true, desde: '2025-02-20' });
    expect(plan(null, null).desde).toBe(hoy);
  });
  it('17 semanas ya usa celdas fijas y 16 no', () => {
    expect(plan('2026-08-31').ancho).toBe(true); // lunes 31 ago a dom 27 dic = 17 semanas
    expect(plan('2026-09-07').ancho).toBe(false); // 16 semanas
    expect(semanasDeRango('2026-08-31', hoy)).toBe(17);
  });
});

describe('caché local', () => {
  let s: Mem;
  const resp = respuestaEjemplo('2026-11-22', '2026-12-21');
  beforeEach(() => { s = new Mem(); });
  it('guarda y lee por usuario y rango', () => {
    expect(claveCache('7', '30d')).toBe('mypr_estadisticas:7:30d');
    expect(guardarCopia('7', '30d', resp, 1000, s)).toBe(true);
    expect(leerCopia('7', '30d', s)?.guardadoEn).toBe(1000);
    expect(leerCopia('8', '30d', s)).toBeNull();
    expect(leerCopia('7', '90d', s)).toBeNull();
  });
  it('conserva solo los 6 rangos más recientes', () => {
    for (let i = 0; i < 9; i++) guardarCopia('7', `2026-01-0${i + 1}_2026-02-01`, resp, 1000 + i, s);
    const l = copiasGuardadas('7', s);
    expect(l).toHaveLength(MAX_COPIAS);
    expect(l[0].guardadoEn).toBe(1008);
    expect(l[l.length - 1].guardadoEn).toBe(1003);
  });
  it('no toca las copias de otro usuario al podar', () => {
    for (let i = 0; i < 8; i++) guardarCopia('8', `${i}d`, resp, i, s);
    for (let i = 0; i < 8; i++) guardarCopia('7', `2026-01-0${i + 1}_2026-02-01`, resp, i, s);
    expect(copiasGuardadas('8', s)).toHaveLength(6);
  });
  it('almacenamiento lleno: devuelve false sin lanzar', () => {
    s.lleno = true;
    expect(guardarCopia('7', '30d', resp, 1, s)).toBe(false);
  });
  it('una copia corrupta se ignora', () => {
    s.setItem(claveCache('7', '30d'), '{no json');
    expect(leerCopia('7', '30d', s)).toBeNull();
    s.setItem(claveCache('7', '90d'), JSON.stringify({ guardadoEn: 1, datos: { v: 1 } }));
    expect(leerCopia('7', '90d', s)).toBeNull();
  });
  it('clave → selección', () => {
    expect(seleccionDeClave('90d')).toEqual({ preset: '90d' });
    expect(seleccionDeClave('2026-11-01_2026-11-20')).toEqual({ preset: 'personalizado', desde: '2026-11-01', hasta: '2026-11-20' });
    expect(seleccionDeClave('2026-11-30_2026-11-20')).toBeNull();
    expect(seleccionDeClave('basura')).toBeNull();
  });
  it('texto de actualización', () => {
    const ms = new Date(2026, 11, 19, 18, 40).getTime();
    expect(textoActualizado(ms, '2026-12-21')).toBe('Actualizado el 19 dic, 18:40');
  });
});

describe('respuesta', () => {
  it('valida la forma mínima', () => {
    expect(esRespuestaEstadisticas(respuestaEjemplo('2026-11-22', '2026-12-21'))).toBe(true);
    expect(esRespuestaEstadisticas(null)).toBe(false);
    expect(esRespuestaEstadisticas({ v: 1 })).toBe(false);
    expect(esRespuestaEstadisticas('<html>')).toBe(false);
  });
  it('petición con desde nulo para «todo»', () => {
    expect(peticionDeRango({ desde: null, hasta: '2026-12-21' }, 60)).toEqual({ desde: null, hasta: '2026-12-21', tzOffsetMin: 60 });
  });
});

describe('récords', () => {
  const r = respuestaEjemplo('2026-11-22', '2026-12-21');
  it('mejora', () => {
    expect(mejoraTexto({ kg: 100, cantidad: 5 }, { kg: 95, cantidad: 6 }, { unitat: 'reps', usaPes: true })).toBe('+5 kg');
    expect(mejoraTexto({ kg: 82.5, cantidad: 6 }, { kg: 80, cantidad: 8 }, { unitat: 'reps', usaPes: true })).toBe('+2,5 kg');
    expect(mejoraTexto({ kg: 0, cantidad: 105 }, { kg: 0, cantidad: 90 }, { unitat: 's', usaPes: false })).toBe('+15 s');
    expect(mejoraTexto({ kg: 0, cantidad: 10 }, null, { unitat: 'reps', usaPes: false })).toBe('');
  });
  it('filas del rango: más reciente primero, con veces y marca completa', () => {
    const f = filasRecordsRango(r, '2026-12-21');
    expect(f.map((x) => x.nombre)).toEqual(['Sentadilla', 'Plancha', 'Press Banca']);
    expect(f[0]).toMatchObject({ marca: '100 kg × 5', detalle: 'sáb 12 dic · +5 kg' });
    expect(f[1].marca).toBe('1:45 min');
    expect(f[2].detalle).toBe('mar 1 dic · +7,5 kg · 3 veces');
  });
  it('un ejercicio que ya no existe se llama «Ejercicio eliminado»', () => {
    const f = filasRecordsRango({ records: r.records, ejercicios: [] }, '2026-12-21');
    expect(f[0].nombre).toBe('Ejercicio eliminado');
  });
  it('siempre: archivados y filtros', () => {
    const f = filasRecordsSiempre([
      { ejercicioId: 1, nombre: 'Curl', archivado: true, unitat: 'reps', usaPes: true, marca: { kg: 30, cantidad: 8 }, fecha: '2026-03-01' },
      { ejercicioId: 2, nombre: 'Carrera', archivado: false, unitat: 'm', usaPes: false, marca: { kg: 0, cantidad: 1500 }, fecha: '2026-05-01' },
    ], '2026-12-21');
    expect(f[0].nombre).toBe('Carrera');
    expect(f[1].archivado).toBe(true);
    expect(tiposPresentes(f.map((x) => x.tipo))).toEqual(['peso', 'distancia']);
    expect(filtrarFilas(f, 'peso', '').map((x) => x.nombre)).toEqual(['Curl']);
    expect(filtrarFilas(f, 'todos', 'carr')).toHaveLength(1);
    expect(filtrarFilas(f, 'todos', 'CURL')).toHaveLength(1);
  });
  it('primeras marcas', () => {
    expect(textoPrimeras(['Hip thrust'])).toBe('Hip thrust');
    expect(textoPrimeras(['A', 'B'])).toBe('A y B');
    expect(textoPrimeras(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C y 2 más');
  });
});

describe('grupos', () => {
  const r = respuestaEjemplo('2026-11-22', '2026-12-21');
  it('volumen quita los de 0 kg y ordena por kg', () => {
    const v = gruposPorModo(r.grupos, 'volumen');
    expect(v.map((g) => g.nombre)).toEqual(['Pectoral', 'Glúteo', 'Cuádriceps', 'Tríceps', 'Dorsal']);
    expect(gruposPorModo(r.grupos, 'series')[0].nombre).toBe('Pectoral');
  });
  it('ejercicios de un grupo (una serie cuenta en cada grupo de su ejercicio)', () => {
    expect(ejerciciosDeGrupo(r.ejercicios, 2, 'series').map((e) => e.nombre)).toEqual(['Remo en polea', 'Dominadas']);
    expect(ejerciciosDeGrupo(r.ejercicios, 2, 'volumen').map((e) => e.nombre)).toEqual(['Remo en polea']);
  });
  it('media semanal solo con 14 días o más', () => {
    expect(mediaSemanalTexto(48, 30, 'series')).toBe('11 por semana');
    expect(mediaSemanalTexto(48, 13, 'series')).toBeNull();
    expect(mediaSemanalTexto(0, 30, 'series')).toBeNull();
    expect(mediaSemanalTexto(21400, 30, 'volumen')).toBe('5,0 T por semana');
  });
});

import {
  anioMinimo, moverAnio, cubiertoDe, normalizarEstadisticas, textoCoberturaInsuficiente, textoToneladasCorto,
} from '../utils/estadisticas';

describe('revisión B2', () => {
  it('mejoras con discos de 1,25 kg no se redondean a 0,1', () => {
    const m = { unitat: 'reps' as const, usaPes: true };
    expect(mejoraTexto({ kg: 81.25, cantidad: 5 }, { kg: 80, cantidad: 5 }, m)).toBe('+1,25 kg');
    expect(mejoraTexto({ kg: 86.25, cantidad: 5 }, { kg: 80, cantidad: 5 }, m)).toBe('+6,25 kg');
  });
  it('año mínimo: no deja recorrer años vacíos anteriores a la primera sesión', () => {
    expect(anioMinimo('2000-01-01', '2025-02-20')).toBe(2025);
    expect(anioMinimo('2025-06-01', '2025-02-20')).toBe(2025);
    expect(anioMinimo('2024-01-01', null)).toBe(2024);
  });
  it('mover el año queda acotado (el calendario no se bloquea fuera del rango)', () => {
    expect(moverAnio(2022, 1, 2025, 2026)).toBe(2025);
    expect(moverAnio(2026, 1, 2025, 2026)).toBe(2026);
    expect(moverAnio(2025, -1, 2025, 2026)).toBe(2025);
    expect(moverAnio(2025, 1, 2025, 2026)).toBe(2026);
  });
  it('cubierto: de diasDesde al domingo de la semana de hasta, sin pasar de hoy', () => {
    const r = respuestaEjemplo('2026-11-22', '2026-12-16', '2026-12-22'); // miércoles → domingo 20
    expect(cubiertoDe(r)).toEqual({ desde: r.diasDesde, hasta: '2026-12-20' });
    expect(cubiertoDe({ ...r, hoy: '2026-12-17' }).hasta).toBe('2026-12-17');
  });
  it('normalizar rellena lo opcional y rechaza lo imprescindible', () => {
    const r = respuestaEjemplo('2026-11-22', '2026-12-21') as any;
    delete r.totales.duracion.mediaSeg; delete r.diasDesde; delete r.ultimoRecordPrevio; delete r.anterior;
    const n = normalizarEstadisticas(r)!;
    expect(n.totales.duracion.mediaSeg).toBeNull();
    expect(n.diasDesde).toBe('2026-11-22');
    expect(n.anterior).toBeNull();
    expect(n.ultimoRecordPrevio).toBeNull();
    expect(normalizarEstadisticas({ ...r, rango: { hasta: 'x' } })).toBeNull();
    expect(normalizarEstadisticas({ ...r, racha: {} })).toBeNull();
  });
  it('textos', () => {
    expect(textoCoberturaInsuficiente(2, 14)).toBe('2 de 14 medidas: hacen falta 3');
    expect(toneladasDisplay(1_560_400)).toBe('1560');
    expect(textoToneladasCorto(30)).toBe('<0,1 T');
    expect(textoToneladasCorto(21400)).toBe('21,4 T');
  });
  it('almacenamiento casi lleno: libera la copia más antigua y reintenta', () => {
    const s = new Mem();
    const r = respuestaEjemplo('2026-11-22', '2026-12-21');
    guardarCopia('7', '7d', r, 1, s); guardarCopia('7', '90d', r, 2, s);
    const orig = s.setItem.bind(s); let n = 0;
    s.setItem = (k: string, v: string) => { if (n++ === 0) throw new Error('Quota'); orig(k, v); };
    expect(guardarCopia('7', '30d', r, 3, s)).toBe(true);
    expect(copiasGuardadas('7', s).map((c) => c.clave).sort()).toEqual(['30d', '90d']);
  });
});
