// Orden de la lista de ejercicios, comas en entrada y salida, rango del eje de las gráficas y «Últimas sesiones»
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { rangoEje, roundedChartOptions } from '../utils/chartTheme';
import { CLAVE_ORDEN, guardarOrden, leerOrden, ordenarEjercicios } from '../utils/ordenEjercicios';
import { formatKgInput, evaluarFormulaPeso } from '../utils/pesoFormula';
import { parseKgEscrito, resolverKgAlEnviar, resolverKgAlSalir } from '../utils/kgInput';
import { nombreAlEditar } from '../utils/ejercicioUtils';
import { leyendaSeries, sesionesDeRespuesta, textoSerieSesion } from '../utils/ultimasSesiones';
import SegDisplay from '../components/SegDisplay.vue';

describe('eje Y de las gráficas del ejercicio', () => {
  it('se ajusta al rango de los datos, con margen', () => {
    const r = rangoEje([80, 82.5, 85, 90]);
    expect(r.min).toBeGreaterThan(60);
    expect(r.min).toBeLessThan(80);
    expect(r.max).toBeGreaterThan(90);
    expect(r.max).toBeLessThanOrEqual(100);
  });
  it('nunca baja de 0', () => {
    expect(rangoEje([2, 40]).min).toBe(0);
    expect(rangoEje([0, 0]).min).toBe(0);
  });
  it('un punto o valores iguales quedan dentro, no en el borde', () => {
    for (const datos of [[100], [100, 100, 100], [1], [0], [12500]]) {
      const r = rangoEje(datos);
      expect(r.min).toBeLessThanOrEqual(datos[0]);
      expect(r.max).toBeGreaterThan(datos[0]);
      if (datos[0] > 0) expect(r.min).toBeLessThan(datos[0]);
    }
    expect(rangoEje([])).toMatchObject({ min: 0, max: 1 });
  });
  it('las opciones usan esos límites y centran un punto único', () => {
    const o = roundedChartOptions({ tooltipLabel: String, datos: [100] });
    const { min, max, paso } = rangoEje([100]);
    expect(o.scales.y).toMatchObject({ min, max, ticks: { stepSize: paso } });
    expect(o.scales.y).not.toHaveProperty('beginAtZero');
    expect(o.scales.x.offset).toBe(true);
    expect(o.locale).toBe('es-ES');
  });
});

describe('marcas del eje', () => {
  const marcas = ({ min, max, paso }: { min: number; max: number; paso: number }) =>
    Array.from({ length: Math.round((max - min) / paso) + 1 }, (_, i) => Math.round((min + i * paso) * 1000) / 1000);

  it('sin peso no hay medias unidades', () => {
    for (const datos of [[8, 9], [8], [1], [0], [2, 3, 3], [45, 46]]) {
      const r = rangoEje(datos, true);
      expect(marcas(r).every(Number.isInteger), `${datos}`).toBe(true);
    }
    const o = roundedChartOptions({ tooltipLabel: String, datos: [8, 9], entero: true });
    expect(o.scales.y.ticks).toMatchObject({ precision: 0 });
    expect(Number.isInteger(o.scales.y.ticks.stepSize)).toBe(true);
  });
  it('siempre regulares y como mucho 4 intervalos', () => {
    for (const datos of [[82.5], [7, 8, 10], [80, 82.5, 90], [8], [0, 1], [2400, 2950], [0.5, 140], [99999]]) {
      for (const entero of [false, true]) {
        const r = rangoEje(datos, entero);
        const n = (r.max - r.min) / r.paso;
        expect(n, `${datos}`).toBeCloseTo(Math.round(n), 6);
        expect(Math.round(n)).toBeLessThanOrEqual(4);
        expect(r.min).toBeLessThanOrEqual(Math.min(...datos));
        expect(r.max).toBeGreaterThanOrEqual(Math.max(...datos));
      }
    }
    expect(marcas(rangoEje([82.5]))).toEqual([70, 80, 90, 100]);
  });
});

describe('nombre al editar un ejercicio', () => {
  it('sin cambios no se toca', () => {
    for (const n of ['Curl Barra EZ', 'remo TRX', 'press  banca']) expect(nombreAlEditar(n, n)).toBe(n);
    expect(nombreAlEditar(' Remo TRX ', 'Remo TRX')).toBe('Remo TRX');
  });
  it('con cambios solo sube la inicial de cada palabra', () => {
    expect(nombreAlEditar('curl barra EZ', 'Curl')).toBe('Curl Barra EZ');
    expect(nombreAlEditar('remo en TRX (mcGill) ', 'Remo')).toBe('Remo En TRX (mcGill)');
    expect(nombreAlEditar('élite iPhone', 'x')).toBe('Élite IPhone');
  });
});

describe('peso al guardar (Intro no dispara blur)', () => {
  it('guarda lo que se ve: fórmula, coma o punto', () => {
    expect(resolverKgAlEnviar('=20x2+20')).toEqual({ ok: true, kg: 60, texto: '60' });
    expect(resolverKgAlEnviar('=2,5+20')).toEqual({ ok: true, kg: 22.5, texto: '22,5' });
    expect(resolverKgAlEnviar('82,5')).toEqual({ ok: true, kg: 82.5, texto: '82,5' });
    expect(resolverKgAlEnviar('82.')).toEqual({ ok: true, kg: 82, texto: '82' });
    expect(resolverKgAlEnviar(',5')).toEqual({ ok: true, kg: 0.5, texto: '0,5' });
  });
  it('vacío o ilegible avisa en lugar de guardar el peso anterior', () => {
    for (const raw of ['', '  ', '=', '=20x', '82,5,5', '12abc', '-5', ',']) expect(resolverKgAlEnviar(raw).ok, raw).toBe(false);
  });
});

describe('orden de los ejercicios', () => {
  const lista = [
    { Nom: 'Zancadas', UltimoUso: 300 }, { Nom: 'Aperturas', UltimoUso: null }, { Nom: 'Curl', UltimoUso: 500 }, { Nom: 'Abductor', UltimoUso: null },
  ];
  const nombres = (l: { Nom: string }[]) => l.map((e) => e.Nom);
  beforeEach(() => localStorage.clear());

  it('recientes: el último usado arriba y los nunca usados al final por nombre; A–Z por nombre', () => {
    expect(nombres(ordenarEjercicios(lista, 'recientes'))).toEqual(['Curl', 'Zancadas', 'Abductor', 'Aperturas']);
    expect(nombres(ordenarEjercicios(lista, 'az'))).toEqual(['Abductor', 'Aperturas', 'Curl', 'Zancadas']);
    expect(nombres(lista)[0]).toBe('Zancadas');
  });
  it('sin el campo (servidor antiguo) queda alfabético', () => {
    expect(nombres(ordenarEjercicios([{ Nom: 'b' }, { Nom: 'a' }], 'recientes'))).toEqual(['a', 'b']);
  });
  it('por defecto «recientes» y se recuerda', () => {
    expect(leerOrden()).toBe('recientes');
    guardarOrden('az');
    expect(localStorage.getItem(CLAVE_ORDEN)).toBe('az');
    expect(leerOrden()).toBe('az');
  });
  it('sin almacenamiento no falla', () => {
    const get = vi.spyOn(localStorage, 'getItem').mockImplementation(() => { throw new Error('no'); });
    const set = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('no'); });
    expect(leerOrden()).toBe('recientes');
    expect(() => guardarOrden('az')).not.toThrow();
    get.mockRestore(); set.mockRestore();
  });
});

describe('coma decimal', () => {
  it('el campo de peso enseña coma y acepta coma y punto', () => {
    expect(formatKgInput(82.5)).toBe('82,5');
    expect(formatKgInput(80)).toBe('80');
    expect(parseKgEscrito('82,5')).toBe(82.5);
    expect(parseKgEscrito('82.5')).toBe(82.5);
    expect(parseKgEscrito(formatKgInput(22.75))).toBe(22.75);
  });
  it('las fórmulas también admiten coma y el resultado sale con coma', () => {
    expect(evaluarFormulaPeso('=2,5x2+20')).toBe(25);
    expect(resolverKgAlSalir('=2,5+20', 0)).toEqual({ tipo: 'formula', valor: 22.5, texto: '22,5' });
  });
  it('el display dibuja una coma con el mismo ancho para «,» y «.»', async () => {
    const render = (value: string) => renderToString(createSSRApp({ render: () => h(SegDisplay, { value }) }));
    const html = await render('82.5');
    expect(html).toContain('coma');
    expect(html).toContain('viewBox="0 0 16 100"');
    expect(html).toContain('aria-label="82,5"');
    expect((await render('82,5')).match(/<polygon[^>]*coma/g)).toHaveLength(1);
  });
});

describe('últimas sesiones', () => {
  it('cada serie según la medida', () => {
    expect(textoSerieSesion({ kg: 80, reps: 8 }, { unitat: 'reps', usaPes: true })).toBe('80 × 8');
    expect(textoSerieSesion({ kg: 82.5, reps: 8 }, { unitat: 'reps', usaPes: true })).toBe('82,5 × 8');
    expect(textoSerieSesion({ kg: 20, reps: 45 }, { unitat: 's', usaPes: true })).toBe('20 × 45 s');
    expect(textoSerieSesion({ kg: 0, reps: 90 }, { unitat: 's', usaPes: false })).toBe('1:30 min');
    expect(textoSerieSesion({ kg: 0, reps: 25 }, { unitat: 'm', usaPes: false })).toBe('25 m');
    expect(textoSerieSesion({ kg: 0, reps: 12 }, { unitat: 'reps', usaPes: false })).toBe('12 reps');
    expect(leyendaSeries({ unitat: 'reps', usaPes: true })).toBe('kg × reps');
    expect(leyendaSeries({ unitat: 'reps', usaPes: false })).toBe('');
  });
  it('rechaza respuestas sin la forma esperada', () => {
    expect(sesionesDeRespuesta({})).toBeNull();
    expect(sesionesDeRespuesta(null)).toBeNull();
    expect(sesionesDeRespuesta({ sesiones: [{ entrenoId: 1, data: 0, nombre: '', series: [] }, null] })).toHaveLength(1);
  });
});
