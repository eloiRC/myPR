import { describe, it, expect } from 'vitest';
import {
  normalizarEstado, normalizarComparacion, normalizarCodigo, codigoValido, formatearCodigo, errorApodo, veredictoConstancia, valoresZonas,
  resumenRadar, sumaZonas, textoCifra, duracionVisible, textoDuracionMedia, textoDuracionTotal, textoMarca, textoMejora, porSemana, lunesDeSemanas, aMilisegundos,
  type Constancia, type EjercicioComun, type Zona,
} from '../utils/comparar';

const semanas = (n: number, f: (i: number) => boolean) => Array.from({ length: n }, (_, i) => f(i));
const cons = (yo: boolean[], otro: boolean[], ganador: Constancia['ganador'], motivo: 'semanas' | 'racha' = 'semanas'): Constancia => ({
  minDias: 2, ganador, motivo,
  yo: { cumplidas: yo.filter(Boolean).length, racha: 3, actual: 0, porSemana: yo }, otro: { cumplidas: otro.filter(Boolean).length, racha: 5, actual: 0, porSemana: otro },
});

describe('normalizarEstado', () => {
  it('descarta relaciones inválidas y tolera campos ausentes', () => {
    const e = normalizarEstado({ apodo: 'Eloi', relaciones: [{ id: 'a', estado: 'activa', rol: 'acepta', apodo: 'Marta', misMarcas: true, marcasActivas: true, caducaEn: null }, { id: 'b', estado: 'rara' }, null, { estado: 'activa' }, { id: 'c', estado: 'invitada', apodo: null, caducaEn: 1_800_000_000 }], extra: 1 });
    expect(e?.relaciones.map((r) => r.id)).toEqual(['a', 'c']);
    expect(e?.relaciones[1].caducaEn).toBe(1_800_000_000_000); // segundos → ms
    expect(e?.relaciones[1].marcasActivas).toBe(false);
    expect(normalizarEstado(null)).toBeNull();
    expect(normalizarEstado({})?.relaciones).toEqual([]);
    expect(aMilisegundos(1_800_000_000_000)).toBe(1_800_000_000_000);
  });
});

describe('normalizarComparacion', () => {
  it('sin semana común devuelve periodo null y el resto vacío', () => {
    const c = normalizarComparacion({ v: 1, otro: { apodo: 'Marta' }, periodo: null, disponibleDesde: '2026-12-28', constancia: null, ritmo: null, zonas: [], ejercicios: null, juntos: null });
    expect(c?.periodo).toBeNull();
    expect(c?.disponibleDesde).toBe('2026-12-28');
    expect(c?.constancia).toBeNull();
  });
  it('tolera respuestas incompletas y limita los ejercicios a 30', () => {
    const lista = Array.from({ length: 40 }, (_, i) => ({ nombre: `E${i}`, unitat: 'reps', usaPes: true, mejor: 'yo', yo: { kg: 1, cantidad: 1, mejora: null }, otro: { kg: 1, cantidad: 1, mejora: 1 } }));
    const c = normalizarComparacion({ otro: { apodo: 'Marta' }, periodo: { desde: '2026-09-28', hasta: '2026-12-20', semanas: 12 }, constancia: { yo: {}, otro: {} }, ritmo: {}, zonas: [{ id: 'pecho', nombre: 'Pecho', yo: 5, otro: -2 }, { nombre: 'sin id' }], ejercicios: { activo: true, total: 40, lista }, juntos: {} });
    expect(c?.periodo?.recortado).toBe(false);
    expect(c?.zonas).toEqual([{ id: 'pecho', nombre: 'Pecho', yo: 5, otro: 0 }]);
    expect(c?.ejercicios?.lista).toHaveLength(30);
    expect(c?.constancia?.ganador).toBeNull();
    expect(c?.ritmo?.yo.duracion).toBeNull();
  });
  it('un valor que no es objeto da null', () => {
    expect(normalizarComparacion('x')).toBeNull();
    expect(normalizarComparacion([])).toBeNull();
  });
});

describe('código y apodo', () => {
  it('acepta minúsculas, espacios y guiones', () => {
    expect(normalizarCodigo(' k7qm-3xrt 9p ')).toBe('K7QM3XRT9P');
    expect(codigoValido('k7qm-3xrt-9p')).toBe(true);
    expect(codigoValido('K7QM-3XRT-9')).toBe(false);
    expect(codigoValido('IIII-OOOO-00')).toBe(false); // letras ambiguas fuera del alfabeto
    expect(formatearCodigo('k7qm3xrt9p')).toBe('K7QM-3XRT-9P');
    expect(formatearCodigo('k7q')).toBe('K7Q');
  });
  it('valida el apodo como el Worker', () => {
    expect(errorApodo('Marta')).toBeNull();
    expect(errorApodo(' a ')).not.toBeNull();
    expect(errorApodo('a'.repeat(21))).not.toBeNull();
    expect(errorApodo('\u200b\u200b')).not.toBeNull();
    expect(errorApodo('\u3164\u3164')).not.toBeNull();
    expect(errorApodo('Ma\nrta')).not.toBeNull();
    expect(errorApodo('\u202eatraM')).not.toBeNull();
    expect(errorApodo('😀😀')).not.toBeNull(); // sin letra ni número
    expect(errorApodo('\u115F\u1160')).not.toBeNull();
    expect(errorApodo('a\u0301\u0302\u0303\u0304')).not.toBeNull(); // marcas apiladas
    expect(errorApodo('M\u0430rta')).not.toBeNull(); // «а» cirílica mezclada con latinas
    expect(errorApodo('𝕏𝕏')).toBeNull(); // se cuentan caracteres, no unidades UTF-16
  });
});

describe('veredicto de constancia (§4.6, §4.9)', () => {
  const ocho = (n: number) => semanas(12, (i) => i < n);
  it('nombra a quien va por delante y nunca a quien va por detrás', () => {
    const v = veredictoConstancia(cons(ocho(9), ocho(10), 'otro'), 'Marta');
    expect(v.titular).toBe('Marta, por una semana');
    const w = veredictoConstancia(cons(ocho(10), ocho(8), 'yo'), 'Marta');
    expect(w.titular).toBe('Tú, por 2 semanas');
    for (const t of [v.titular, w.titular]) expect(t).not.toMatch(/pierd|peor|último/i);
  });
  it('con diferencia del doble o más no pone cifra en el titular', () => {
    expect(veredictoConstancia(cons(ocho(3), ocho(10), 'otro'), 'Marta').titular).toBe('Marta lleva más semanas cumplidas');
    expect(veredictoConstancia(cons(ocho(10), ocho(0), 'yo'), 'Marta').titular).toBe('Llevas más semanas cumplidas');
  });
  it('empate, desempate por racha y falta de semanas', () => {
    expect(veredictoConstancia(cons(ocho(8), ocho(8), 'empate'), 'Marta').titular).toBe('Vais iguales');
    expect(veredictoConstancia(cons(ocho(8), ocho(8), 'otro', 'racha'), 'Marta').titular).toBe('Marta, por la racha más larga');
    const poca = veredictoConstancia(cons(semanas(3, () => true), semanas(3, () => false), null), 'Marta');
    expect(poca.ganador).toBeNull();
    expect(poca.detalle).toMatch(/Con 4 semanas en común diremos quién es más constante/);
  });
  it('lunesDeSemanas avanza de siete en siete', () => {
    expect(lunesDeSemanas('2026-12-21', 3)).toEqual(['2026-12-21', '2026-12-28', '2027-01-04']);
  });
});

describe('zonas y radar', () => {
  const zonas: Zona[] = [{ id: 'pecho', nombre: 'Pecho', yo: 120, otro: 60 }, { id: 'espalda', nombre: 'Espalda', yo: 120, otro: 240 }, { id: 'otros', nombre: 'Otros', yo: 9, otro: 9 }];
  it('siempre son ocho zonas en orden y las ausentes valen 0', () => {
    const f = valoresZonas(zonas, 'series', 12);
    expect(f.map((x) => x.id)).toEqual(['pecho', 'hombros', 'brazos', 'core', 'cuadriceps', 'gemelos', 'femoral_gluteo', 'espalda']);
    expect(f[0]).toMatchObject({ yo: 10, otro: 5 });
    expect(f[1]).toMatchObject({ yo: 0, otro: 0 });
  });
  it('el reparto suma 100 % por persona sobre las ocho zonas (sin «otros»)', () => {
    const f = valoresZonas(zonas, 'reparto', 12);
    expect(sumaZonas(f, 'yo')).toBeCloseTo(100, 0);
    expect(sumaZonas(f, 'otro')).toBeCloseTo(100, 0);
  });
  it('sin series en una persona no se divide por cero', () => {
    const f = valoresZonas(zonas.map((z) => ({ ...z, otro: 0 })), 'reparto', 12);
    expect(sumaZonas(f, 'otro')).toBe(0);
  });
  it('el resumen nombra la mayor diferencia, los casos vacíos y los iguales', () => {
    const f = valoresZonas(zonas, 'series', 12);
    expect(resumenRadar(f, 'series', 'Marta')).toBe('Series por semana y zona. Donde más diferencia hay: espalda, tú 10 y Marta 20.');
    expect(resumenRadar(valoresZonas([], 'series', 12), 'series', 'Marta')).toMatch(/Sin series/);
    expect(resumenRadar(valoresZonas(zonas.map((z) => ({ ...z, otro: 0 })), 'series', 12), 'series', 'Marta')).toMatch(/Marta no tiene series.*solo lo tuyo/);
    expect(resumenRadar(valoresZonas(zonas.map((z) => ({ ...z, otro: z.yo })), 'series', 12), 'series', 'Marta')).toMatch(/igual en todas/);
  });
});

describe('ritmo y duración', () => {
  it('la media por semana incluye las semanas en blanco y usa un decimal', () => {
    expect(porSemana(37, 12)).toBe(3.1);
    expect(porSemana(5, 0)).toBe(0);
  });
  it('duración solo con 3 sesiones medidas; con menos del 80 % el total es aproximado', () => {
    expect(duracionVisible({ sesiones: 10, series: 1, duracion: { mediaSeg: 100, totalSeg: 1000, medidas: 2 } })).toBeNull();
    expect(duracionVisible({ sesiones: 10, series: 1, duracion: null })).toBeNull();
    expect(duracionVisible({ sesiones: 10, series: 1, duracion: { mediaSeg: 100, totalSeg: 1000, medidas: 3 } })?.aproximada).toBe(true);
    expect(duracionVisible({ sesiones: 10, series: 1, duracion: { mediaSeg: 100, totalSeg: 1000, medidas: 8 } })?.aproximada).toBe(false);
  });
  it('formatos de tiempo', () => {
    expect(textoDuracionMedia(3720)).toBe('62 min');
    expect(textoDuracionMedia(7500)).toBe('2 h 5 min');
    expect(textoDuracionTotal(137_640)).toBe('38 h');
    expect(textoDuracionTotal(5400)).toBe('90 min');
    expect(textoDuracionTotal(3600 * 9.5)).toBe('9,5 h');
  });
});

describe('ejercicios en común', () => {
  const base: EjercicioComun = { nombre: 'Press Banca', unitat: 'reps', usaPes: true, mejor: 'yo', yo: { kg: 82.5, cantidad: 6, mejora: 2.5 }, otro: { kg: 55, cantidad: 8, mejora: null } };
  it('marcas con peso, sin peso y en segundos', () => {
    expect(textoMarca(base, base.yo)).toBe('82,5 kg × 6');
    expect(textoMarca({ ...base, usaPes: false }, { kg: null, cantidad: 10, mejora: null })).toBe('10 reps');
    expect(textoMarca({ ...base, unitat: 's', usaPes: false }, { kg: null, cantidad: 60, mejora: null })).toBe('60 s');
  });
  it('mejora: kg con peso, sin marca previa no se muestra', () => {
    expect(textoMejora(base, base.yo)).toBe('+2,5 kg');
    expect(textoMejora(base, base.otro)).toBeNull();
    expect(textoMejora(base, { kg: 80, cantidad: 6, mejora: 0 })).toBe('Sin marca nueva');
    expect(textoMejora({ ...base, usaPes: false }, { kg: null, cantidad: 12, mejora: 2 })).toBe('+2 reps');
  });
});

describe('contrato con el Worker real', () => {
  const ids = ['pecho', 'hombros', 'brazos', 'core', 'cuadriceps', 'gemelos', 'femoral_gluteo', 'espalda'];
  it('las ocho zonas del Worker llegan con valores y ninguna sale a 0', () => {
    const c = normalizarComparacion({ v: 1, otro: { apodo: 'Marta' }, periodo: { desde: '2026-09-28', hasta: '2026-12-20', semanas: 12, recortado: true, recorte: 'maximo' }, zonas: [...ids.map((id) => ({ id, nombre: id, yo: 24, otro: 12 })), { id: 'otros', nombre: 'Otros', yo: 1, otro: 0 }] });
    expect(c?.periodo?.recorte).toBe('maximo');
    const f = valoresZonas(c!.zonas, 'series', 12);
    expect(f.every((x) => x.yo === 2 && x.otro === 1)).toBe(true);
    expect(sumaZonas(valoresZonas(c!.zonas, 'reparto', 12), 'yo')).toBeCloseTo(100, 5);
  });
  it('recortado sin recorte se interpreta como recorte del inicio; sin zonas (periodo null) la lista queda vacía', () => {
    expect(normalizarComparacion({ otro: { apodo: 'M' }, periodo: { desde: 'a', hasta: 'b', semanas: 1, recortado: true } })?.periodo?.recorte).toBe('inicio');
    expect(normalizarComparacion({ otro: {}, periodo: null, zonas: null })?.zonas).toEqual([]);
  });
  it('pocas series en muchas semanas no desaparecen por redondeo', () => {
    const f = valoresZonas([{ id: 'pecho', nombre: 'Pecho', yo: 7, otro: 0 }], 'series', 156);
    expect(f[0].yo).toBeGreaterThan(0);
    expect(textoCifra(f[0].yo)).toBe('<0,1');
    expect(resumenRadar(f, 'series', 'Marta')).not.toMatch(/Sin series/);
  });
});
