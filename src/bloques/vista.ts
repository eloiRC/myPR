// Vista JSON del bloque activo: la misma estructura sirve para GET /api/block (pantalla Plan) y para get_block (compacta).
import { volumenSemana, type BloqueMeta } from './plan';
import type { ContextoBloque } from './contexto';
import type { PropuestaFila } from './db';

export interface CambioAplicado { proposalId: number; fecha: number; tipo: string; resumen: string; motivo: string | null }

const nombreEj = (c: ContextoBloque, id: number) => c.ejercicios.get(id)?.nombre ?? `Ejercicio ${id}`;
const nombreGr = (c: ContextoBloque, id: number) => c.grupos.get(id) ?? `Grupo ${id}`;

export function vistaPropuesta(p: PropuestaFila | null) {
  if (!p) return null;
  return { proposalId: p.proposalId, tipo: p.tipo, resumen: p.resumen, avisos: p.avisos, motivo: p.motivo, jobId: p.jobId, createdAt: p.createdAt };
}

/** Respuesta de GET /api/block cuando no hay bloque activo (o no está la migración) */
export function vistaSinBloque(c: Pick<ContextoBloque, 'disponible' | 'propuesta'>, hoy: string) {
  return { disponible: c.disponible, bloque: null, estaSemana: null, hoyToca: null, cumplimiento: null, cambios: [], propuestaPendiente: vistaPropuesta(c.propuesta), hoy };
}

export function construirVistaBloque(c: ContextoBloque, o: { cambios?: CambioAplicado[]; compacto?: boolean; todasLasSemanas?: boolean; hoy?: string } = {}) {
  const b = c.bloque!;
  const e = c.estado!;
  const plan = b.plan;
  const meta: BloqueMeta = b;
  const semanasVis = o.compacto && !o.todasLasSemanas
    ? plan.semanas.filter(s => s.n >= Math.max(1, (e.semana?.n ?? 1) - 1) && s.n <= (e.semana?.n ?? 1) + 2)
    : plan.semanas;
  const sesiones = plan.sesiones.map(s => ({
    clave: s.clave, nombre: s.nombre, grupos: s.grupos.map(g => ({ id: g, nombre: nombreGr(c, g) })),
    ejes: s.ejes.map(x => ({ exerciseId: x.exerciseId, nombre: nombreEj(c, x.exerciseId), repsMin: x.repsMin, repsMax: x.repsMax, progresion: x.progresion ?? null, incrementoKg: x.incrementoKg ?? null, disponible: !(c.ejercicios.get(x.exerciseId)?.archivado ?? true) })),
  }));
  const sug = e.sugerida;
  const ses = sug ? plan.sesiones.find(s => s.clave === sug.clave) : undefined;
  const refSem = c.semanaObjetivo;
  const hoyToca = sug && ses && refSem ? {
    sesion: sug.clave, nombre: ses.nombre, motivo: sug.motivo, extra: !!sug.extra, semana: refSem.n, rir: refSem.rir,
    // Campo nuevo (los fronts anteriores lo ignoran): ya se entrenó hoy, así que esta sesión es «el siguiente entreno»
    yaEntrenadoHoy: !!e.hoyEntrenado,
    ejes: ses.ejes.map(x => {
      const ob = c.objetivos.get(x.exerciseId);
      return {
        exerciseId: x.exerciseId, nombre: nombreEj(c, x.exerciseId),
        rango: ob?.rango ?? { min: x.repsMin, max: x.repsMax },
        series: ob ? ob.normal.map(s => ({ kg: s.kg, reps: s.reps })) : [], cansado: ob ? ob.cansado.map(s => ({ kg: s.kg, reps: s.reps })) : [],
        rirObjetivo: ob?.rirObjetivo ?? refSem.rir, tipo: ob?.tipo ?? null,
      };
    }),
    presupuesto: e.presupuesto.map(p => ({ grupoId: p.grupoId, grupo: nombreGr(c, p.grupoId), min: p.min, max: p.max })),
    alternativas: e.alternativas.map(a => ({ sesion: a.clave, nombre: plan.sesiones.find(s => s.clave === a.clave)?.nombre ?? a.clave, motivo: a.motivo })),
    noRecomendables: e.noRecomendables.map(a => ({ sesion: a.clave, nombre: plan.sesiones.find(s => s.clave === a.clave)?.nombre ?? a.clave, motivo: a.motivo })),
  } : null;
  return {
    disponible: true,
    bloque: {
      id: b.blockId, nombre: meta.nombre, objetivo: meta.objetivo, estado: b.estado, fechaInicio: meta.fechaInicio, fechaFin: meta.fechaFin, diasSemana: meta.diasSemana,
      hyrox: meta.fechaCompeticion ? { fecha: meta.fechaCompeticion, categoria: meta.categoriaCompeticion } : null,
      version: b.version, notas: plan.notas ?? null, fase: e.fase, semanaActual: e.semana?.n ?? null, totalSemanas: e.total,
      sesiones,
      semanas: semanasVis.map(s => ({ n: s.n, lunes: s.lunes, tipo: s.tipo, rir: s.rir, factorVolumen: s.factorVolumen, nota: s.nota ?? null, volumen: Object.entries(volumenSemana(plan, s.n)).map(([g, [min, max]]) => ({ grupoId: Number(g), grupo: nombreGr(c, Number(g)), min, max })) })),
    },
    estaSemana: {
      fase: e.fase, semana: e.semana?.n ?? null, tipo: e.semana?.tipo ?? null, diasQuedan: e.diasQuedan,
      sesionesHechas: e.sesionesHechas, sesionesPrevistas: e.sesionesPrevistas,
      hechas: e.hechas.map(h => ({ ...h, nombre: plan.sesiones.find(s => s.clave === h.sesion)?.nombre ?? h.sesion })),
      pendientes: e.pendientes, omitidas: e.omitidas,
      volumen: e.volumenSemana.map(v => ({ grupoId: v.grupoId, grupo: nombreGr(c, v.grupoId), hecho: v.hecho, min: v.min, max: v.max })),
      senales: e.senalesUsuario, ...(o.compacto ? { senalesParaCoach: e.senales } : {}), diasSinEntrenar: e.diasSinEntrenar,
    },
    hoyToca,
    // Cada eje con su nombre (campo nuevo; los fronts anteriores lo ignoran)
    cumplimiento: { ...e.cumplimiento, ejes: { ...e.cumplimiento.ejes, detalle: e.cumplimiento.ejes.detalle.map(d => ({ ...d, nombre: nombreEj(c, d.exerciseId) })) } },
    cambios: o.cambios ?? [],
    propuestaPendiente: vistaPropuesta(c.propuesta),
    hoy: o.hoy ?? null,
  };
}
