import { describe, it, expect } from 'vitest';
import {
  construirPayloadChat, componerEstadoHoy, ESTADO_HOY_DEFECTO, sugerenciasPlan, sugerenciasEntreno, PREGUNTA_SEGUIMIENTO, propuestaDeEsteJob, mensajeLocalResolucion, hayBloqueActivo,
} from '../utils/chatPlan';
import type { Propuesta } from '../utils/bloque';

const base = { message: 'hola', history: [{ role: 'user' as const, content: 'x' }], requestId: 'r1', tzOffsetMin: 60 };

describe('payload del chat por modo', () => {
  it('plan: mode plan, tzOffsetMin y sin entreno', () => {
    const p = construirPayloadChat({ ...base, modo: 'plan', currentTraining: { entreno: 1 } });
    expect(p).toEqual({ message: 'hola', mode: 'plan', history: base.history, requestId: 'r1', tzOffsetMin: 60 });
    expect(p).not.toHaveProperty('currentTraining');
  });
  it('entreno: lleva el entreno y tzOffsetMin', () => {
    const p = construirPayloadChat({ ...base, modo: 'entreno', currentTraining: { entreno: 1 } });
    expect(p).toMatchObject({ message: 'hola', currentTraining: { entreno: 1 }, chatId: null, tzOffsetMin: 60 });
    expect(p).not.toHaveProperty('mode');
  });
  it('entrevista: contrato anterior, sin tzOffsetMin', () => {
    const p = construirPayloadChat({ ...base, modo: 'entrevista' });
    expect(p).toEqual({ message: 'hola', mode: 'entrevista', history: base.history, requestId: 'r1' });
  });
});

describe('selector de estado del día', () => {
  it('por defecto: normal, 60 min, sin molestias (un solo toque)', () => {
    expect(componerEstadoHoy(ESTADO_HOY_DEFECTO)).toBe('Entreno de hoy. Energía: normal. Tiempo: 60 min. Molestias: no.');
  });
  it('cansado y 45 min', () => {
    expect(componerEstadoHoy({ ...ESTADO_HOY_DEFECTO, energia: 'cansado', tiempo: 45 })).toBe('Entreno de hoy. Energía: cansado. Tiempo: 45 min. Molestias: no.');
  });
  it('75′+ y molestias con detalle (recortado y sin punto final)', () => {
    expect(componerEstadoHoy({ energia: 'bien', tiempo: 75, molestias: true, detalleMolestias: '  hombro   derecho. ' }))
      .toBe('Entreno de hoy. Energía: bien. Tiempo: 75 min o más. Molestias: sí, hombro derecho.');
    expect(componerEstadoHoy({ ...ESTADO_HOY_DEFECTO, molestias: true })).toBe('Entreno de hoy. Energía: normal. Tiempo: 60 min. Molestias: sí.');
    // Con «no» el detalle escrito antes se ignora
    expect(componerEstadoHoy({ ...ESTADO_HOY_DEFECTO, detalleMolestias: 'rodilla' })).toContain('Molestias: no.');
    expect(componerEstadoHoy({ ...ESTADO_HOY_DEFECTO, molestias: true, detalleMolestias: 'x'.repeat(500) }).length).toBeLessThan(300);
  });
});

describe('sugerencias del modo plan', () => {
  it('sin bloque solo lo que tiene sentido; con bloque o sin saber, las cuatro', () => {
    expect(sugerenciasPlan(false)).toEqual(['Planificar un bloque', 'Tengo una competición']);
    expect(sugerenciasPlan(true)).toHaveLength(4);
    expect(sugerenciasPlan(undefined)).toContain('Mete una semana de descarga');
    expect(sugerenciasPlan(true)[1]).toBe('Planificar un bloque');
  });
});

describe('tarjeta de propuesta en el chat', () => {
  const p: Propuesta = { proposalId: 12, tipo: 'crear', resumen: 'r', avisos: [], motivo: '', jobId: 'job-9', creadaEn: null };
  it('solo se pinta bajo el mensaje del job que la creó', () => {
    expect(propuestaDeEsteJob(p, 'job-9')).toBe(true);
    expect(propuestaDeEsteJob(p, 'job-1')).toBe(false);
    expect(propuestaDeEsteJob({ ...p, jobId: null }, 'job-9')).toBe(false);
    expect(propuestaDeEsteJob(null, 'job-9')).toBe(false);
  });
  it('mensaje local tras Activar / Aplicar / Descartar', () => {
    expect(mensajeLocalResolucion('crear', 'aplicada', 'lun 4 ene')).toBe('Bloque activado. Empieza el lun 4 ene.');
    expect(mensajeLocalResolucion('crear', 'aplicada')).toBe('Bloque activado.');
    expect(mensajeLocalResolucion('cambiar', 'aplicada')).toBe('Cambio aplicado al plan.');
    expect(mensajeLocalResolucion('cerrar', 'aplicada')).toBe('Bloque cerrado.');
    expect(mensajeLocalResolucion('crear', 'descartada')).toContain('descartada');
    expect(mensajeLocalResolucion('cambiar', 'descartada')).toContain('como estaba');
  });
  it('el selector del día solo con bloque en marcha o próximo', () => {
    expect(hayBloqueActivo({ fase: 'en_curso' })).toBe(true);
    expect(hayBloqueActivo({ fase: 'proximo' })).toBe(true);
    expect(hayBloqueActivo({ fase: 'terminado' })).toBe(false);
    expect(hayBloqueActivo(null)).toBe(false);
  });
});

describe('seguimiento del plan en los chips', () => {
  it('el modo plan ofrece «¿Cómo va el plan?» en lugar de «¿Cómo va el bloque?»', () => {
    expect(sugerenciasPlan(true)).toContain('¿Cómo va el plan?');
    expect(sugerenciasPlan(undefined)).not.toContain('¿Cómo va el bloque?');
    expect(sugerenciasPlan(false)).not.toContain(PREGUNTA_SEGUIMIENTO);
  });
  it('el chat de entreno con bloque activo añade el seguimiento y quita «Propón el entreno de hoy»', () => {
    const base = ['Propón el entreno de hoy', 'Dame 2 opciones distintas'];
    expect(sugerenciasEntreno(base, true)).toEqual(['¿Cómo va el plan?', 'Dame 2 opciones distintas']);
    expect(sugerenciasEntreno(base, false)).toEqual(base);
    expect(sugerenciasEntreno(['¿Cómo va el plan?'], true)).toEqual(['¿Cómo va el plan?']);
  });
});

describe('chips del plan según el estado de carga', () => {
  it('con bloque, el seguimiento va primero; mientras carga no aparece', () => {
    expect(sugerenciasPlan(true)[0]).toBe(PREGUNTA_SEGUIMIENTO);
    expect(sugerenciasPlan(undefined)).not.toContain(PREGUNTA_SEGUIMIENTO);
  });
});
