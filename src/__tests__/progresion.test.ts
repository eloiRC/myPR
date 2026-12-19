import { describe, it, expect } from 'vitest';
import { objetivoHoy, rangoDe, incrementoDe, incrementosDeMemoria, bloqueProgresion, semanasEstancado, type Exposicion } from '../progresion';

const DAY = 86400;
const NOW = 1_800_000_000;
const REPS = { unitat: 'reps', usaPes: true } as const;
const SIN_PESO = { unitat: 'reps', usaPes: false } as const;
const exp = (diasAtras: number, ...sets: [number, number][]): Exposicion => ({ fecha: NOW - diasAtras * DAY, sets: sets.map(([kg, reps]) => ({ kg, reps })) });

describe('objetivoHoy (doble progresión)', () => {
  it('techo alcanzado en todas las series: sube carga y vuelve al mínimo del rango', () => {
    const o = objetivoHoy([exp(4, [60, 12], [60, 12], [60, 12]), exp(10, [60, 12], [60, 11], [60, 10]), exp(17, [60, 10], [60, 10], [60, 9])], REPS, 'Remo Polea');
    expect(o.rango).toEqual({ min: 12, max: 15 }); // mediana 12 → rango 12-15, no alcanzó el techo
    expect(o.tipo).toBe('subir_reps');
    const t = objetivoHoy([exp(4, [80, 8], [80, 8], [80, 8]), exp(11, [80, 8], [80, 7], [80, 7])], REPS, 'Press Banca');
    expect(t.rango).toEqual({ min: 8, max: 12 });
    // con rango 6-8 (mediana 6-7) el techo es 8
    const t2 = objetivoHoy([exp(4, [80, 8], [80, 8], [80, 8]), exp(11, [80, 7], [80, 7], [80, 7]), exp(18, [80, 6], [80, 6], [80, 6])], REPS, 'Press Banca');
    expect(t2.rango).toEqual({ min: 6, max: 8 });
    expect(t2.tipo).toBe('subir_carga');
    expect(t2.objetivo).toEqual([{ kg: 82.5, reps: 6 }, { kg: 82.5, reps: 6 }, { kg: 82.5, reps: 6 }]);
  });

  it('a medias: mismas cargas y +1 rep', () => {
    const o = objetivoHoy([exp(4, [80, 8], [80, 7], [80, 6]), exp(11, [80, 7], [80, 7], [80, 6]), exp(18, [80, 6], [80, 6], [80, 6])], REPS, 'Press Banca');
    expect(o.tipo).toBe('subir_reps');
    expect(o.objetivo).toEqual([{ kg: 80, reps: 8 }, { kg: 80, reps: 8 }, { kg: 80, reps: 7 }]);
  });

  it('mancuernas: 2 kg por mancuerna, o 4 si el usuario anota la suma', () => {
    const h = [exp(4, [20, 12], [20, 12]), exp(11, [20, 12], [20, 12]), exp(18, [20, 12], [20, 12])];
    expect(incrementoDe('Press Mancuernas', {})).toBe(2);
    expect(incrementoDe('Press Mancuernas', { mancuernasEnSuma: true })).toBe(4);
    expect(incrementoDe('Remo Polea', {})).toBe(2.5);
    expect(incrementoDe('Press Banca', { barra: 1.25 })).toBe(1.25);
    expect(objetivoHoy(h.map(e => ({ ...e, sets: e.sets.map(s => ({ ...s, reps: 20 })) })), REPS, 'Elevaciones Mancuernas').objetivo[0].kg).toBe(22);
  });

  it('estancado 3+ semanas: avisa de variación o descarga', () => {
    const o = objetivoHoy([exp(2, [60, 12], [60, 12]), exp(9, [60, 12], [60, 12]), exp(16, [60, 12], [60, 12]), exp(23, [60, 12], [60, 12]), exp(30, [60, 12], [60, 12])], REPS, 'Curl Femoral');
    expect(o.estancadoSemanas).toBeGreaterThanOrEqual(3);
    expect(o.aviso).toMatch(/variación|descarga/);
    expect(semanasEstancado([exp(2, [60, 12]), exp(9, [55, 12]), exp(16, [50, 12])])).toBeNull();
  });

  it('sin historial: sin objetivo', () => {
    const o = objetivoHoy([], REPS, 'Press Banca');
    expect(o).toMatchObject({ tipo: 'sin_historial', objetivo: [], ultima: null, rango: null });
  });

  it('peso 0 (sin carga): progresa en reps y al llegar al techo sugiere carga o variante', () => {
    const o = objetivoHoy([exp(3, [0, 10], [0, 9]), exp(10, [0, 9], [0, 9])], SIN_PESO, 'Dominadas');
    expect(o.objetivo).toEqual([{ kg: 0, reps: 11 }, { kg: 0, reps: 10 }]);
    const techo = objetivoHoy([exp(3, [0, 12], [0, 12]), exp(10, [0, 11], [0, 11]), exp(17, [0, 10], [0, 10])], SIN_PESO, 'Fondos');
    expect(techo.aviso).toMatch(/carga externa|variante/);
    expect(techo.objetivo.every(s => s.kg === 0)).toBe(true);
  });

  it('dos sesiones seguidas por debajo del rango: baja un 5 %', () => {
    const o = objetivoHoy([exp(3, [100, 5], [100, 4]), exp(10, [100, 5], [100, 5]), exp(17, [100, 8], [100, 8]), exp(24, [100, 8], [100, 8])], REPS, 'Press Banca');
    expect(rangoDe([exp(3, [100, 5]), exp(10, [100, 5]), exp(17, [100, 8])]).max).toBe(6);
    expect(objetivoHoy([exp(3, [60, 5], [60, 4]), exp(10, [60, 5], [60, 5]), exp(17, [60, 8], [60, 8])], REPS, 'Remo con barra').objetivo[0].kg).toBe(57.5);
    expect(o.tipo).toBe('bajar_carga');
    expect(o.objetivo[0].kg).toBe(95);
  });

  it('metros: sube la cantidad sin cambiar la carga', () => {
    const o = objetivoHoy([exp(3, [64, 50]), exp(10, [64, 50])], { unitat: 'm', usaPes: true }, 'Farmer Carry');
    expect(o.tipo).toBe('subir_cantidad');
    expect(o.objetivo[0]).toEqual({ kg: 64, reps: 55 });
  });
});

describe('incrementosDeMemoria', () => {
  it('lee incrementos y la convención de mancuernas en suma', () => {
    const inc = incrementosDeMemoria([
      { Text: 'Anota las mancuernas como la suma de las dos. Incremento en poleas 1,25 kg' },
      
    ]);
    expect(inc).toMatchObject({ mancuernasEnSuma: true, polea: 1.25 });
    expect(incrementosDeMemoria([{ Text: 'Objetivo Hyrox' }])).toEqual({});
  });
});

describe('bloqueProgresion', () => {
  it('incluye último resultado, objetivo y RIR por defecto; ignora ejercicios antiguos', () => {
    const txt = bloqueProgresion([
      { ejercicioId: 1, nombre: 'Press Banca', medida: REPS, exposiciones: [exp(4, [80, 8], [80, 8]), exp(11, [80, 7], [80, 7]), exp(18, [80, 6], [80, 6])] },
      { ejercicioId: 2, nombre: 'Antiguo', medida: REPS, exposiciones: [exp(200, [10, 10])] },
    ], NOW);
    expect(txt).toContain('RIR objetivo 2');
    expect(txt).toContain('Press Banca (ej. 1)');
    expect(txt).toContain('última hace 4d: 2×80kg×8');
    expect(txt).toContain('HOY 2×82.5kg×6');
    expect(txt.length).toBeLessThan(600);
    expect(txt).not.toContain('Antiguo');
  });
});

describe('revisión: C1 falsa bajada tras subir carga', () => {
  it('60×12 → 62,5 → 7,7,6 → 7,7,7 no baja la carga ni cambia el rango', () => {
    const h = [exp(3, [62.5, 7], [62.5, 7], [62.5, 7]), exp(10, [62.5, 7], [62.5, 7], [62.5, 6]), exp(17, [60, 12], [60, 12], [60, 12]), exp(24, [60, 12], [60, 12], [60, 11])];
    const o = objetivoHoy(h, REPS, 'Press Banca');
    expect(o.tipo).not.toBe('bajar_carga');
    expect(o.rango).toEqual({ min: 12, max: 15 });
    expect(o.objetivo[0].kg).toBe(62.5);
  });
  it('rango 12-15: subida y luego 10, 11; y rango 8-12: subida, 8, 9, 10', () => {
    const a = objetivoHoy([exp(3, [62.5, 11], [62.5, 10]), exp(10, [62.5, 10], [62.5, 10]), exp(17, [60, 15], [60, 15]), exp(24, [60, 15], [60, 14])], REPS, 'Press Banca');
    expect(a.tipo).not.toBe('bajar_carga');
    const b = objetivoHoy([exp(3, [82.5, 10]), exp(10, [82.5, 9]), exp(17, [82.5, 8]), exp(24, [80, 10]), exp(31, [80, 10])], REPS, 'Press Banca');
    expect(b.tipo).toBe('subir_reps');
    expect(b.rango).toEqual({ min: 8, max: 12 });
  });
});

describe('revisión: C2 estancamiento y subida de carga', () => {
  it('subida de carga y +1 rep por semana durante 3 semanas no es estancamiento', () => {
    const h = [exp(1, [62.5, 10]), exp(8, [62.5, 9]), exp(15, [62.5, 8]), exp(22, [60, 12])];
    expect(semanasEstancado(h)).toBeNull();
    expect(objetivoHoy(h, REPS, 'Curl con barra').estancadoSemanas).toBeNull();
  });
  it('mismas reps con la misma carga 3+ semanas sí lo es', () => {
    expect(semanasEstancado([exp(1, [60, 12]), exp(8, [60, 12]), exp(15, [60, 12]), exp(22, [60, 12])])).toBe(3);
  });
});

describe('revisión: M1 incrementos desde la memoria', () => {
  it('cada incremento a su equipo, negaciones y discos', () => {
    expect(incrementosDeMemoria([{ Text: 'Subo 2,5 kg en barra y 1 kg en mancuernas' }])).toMatchObject({ barra: 2.5, mancuerna: 1 });
    expect(incrementosDeMemoria([{ Text: 'En mancuernas anoto el peso de una mancuerna, no la suma' }]).mancuernasEnSuma).toBe(false);
    const d = incrementosDeMemoria([{ Text: 'Tengo discos de 1,25 kg' }]);
    expect(d.barra).toBe(2.5);
    expect(incrementosDeMemoria([{ Text: 'Incrementos: barra 2,5 kg; mancuerna 2 kg por mancuerna; polea 1,25 kg; máquina 5 kg; mancuernas anotadas en suma' }]))
      .toEqual({ barra: 2.5, mancuerna: 2, polea: 1.25, maquina: 5, mancuernasEnSuma: true });
  });
});

describe('revisión: M5, M9 y otros', () => {
  it('el rango sale de las series con la carga máxima, no de los back-offs', () => {
    expect(rangoDe([exp(3, [80, 6], [60, 14], [60, 14])])).toEqual({ min: 6, max: 8 });
  });
  it('RIR: ≥3 con techo no alcanzado avisa; 0 con techo no sube carga', () => {
    const sobrado = objetivoHoy([{ fecha: NOW - DAY, sets: [{ kg: 80, reps: 9, rir: 3 }, { kg: 80, reps: 8, rir: 4 }] }, exp(8, [80, 8], [80, 8])], REPS, 'Press Banca');
    expect(sobrado.aviso).toMatch(/RIR medio 3\.5/);
    const fallo = objetivoHoy([{ fecha: NOW - DAY, sets: [{ kg: 80, reps: 12, rir: 0 }, { kg: 80, reps: 12, rir: 0 }] }, exp(8, [80, 11], [80, 11]), exp(15, [80, 10], [80, 10])], REPS, 'Press Banca');
    expect(fallo.tipo).toBe('mantener');
    expect(fallo.objetivo[0].kg).toBe(80);
  });
  it('serie abandonada: mantiene el número de series de la sesión anterior', () => {
    const o = objetivoHoy([exp(3, [80, 8]), exp(10, [80, 8], [80, 8], [80, 8])], REPS, 'Press Banca');
    expect(o.objetivo).toHaveLength(3);
  });
});
