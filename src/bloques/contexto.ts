// Carga el bloque activo con su estado calculado y el objetivo de hoy de cada eje. Lo usan el chat del coach (contexto volátil)
// y GET /api/block. Orquesta db.ts (lecturas), estado.ts y progresionBloque.ts (puro).
import { medidaDe, type Medida } from '../medidas';
import { incrementosDeMemoria } from '../progresion';
import { sumaDias, type SemanaPlan } from './plan';
import { cargarBloque, cargarDatosEstado, cargarExposiciones, esErrorSinMigracion, type BloqueFila, type PropuestaFila } from './db';
import { estadoBloque, type EstadoBloque } from './estado';
import { objetivosDelDia, type ObjetivosEje } from './progresionBloque';

export interface EjercicioNombre { nombre: string; archivado: boolean; medida: Medida }

export interface ContextoBloque {
  disponible: boolean;
  bloque: BloqueFila | null;
  propuesta: PropuestaFila | null;
  estado: EstadoBloque | null;
  /** Semana a la que se refieren los objetivos (la actual, o la primera si el bloque aún no ha empezado) */
  semanaObjetivo: SemanaPlan | null;
  /** exerciseId de cada eje -> objetivo de hoy */
  objetivos: Map<number, ObjetivosEje>;
  ejercicios: Map<number, EjercicioNombre>;
  grupos: Map<number, string>;
}

const vacio = (disponible: boolean, propuesta: PropuestaFila | null = null): ContextoBloque => ({
  disponible, bloque: null, propuesta, estado: null, semanaObjetivo: null, objetivos: new Map(), ejercicios: new Map(), grupos: new Map(),
});

export interface OpcionesContextoBloque {
  hoy: string;
  tzOffsetMin: number;
  nowSec: number;
  /** Entreno abierto del chat: lo que ya hay en él no cuenta como hecho */
  excluirEntrenoId?: number | null;
  /** Memorias activas (los incrementos de carga salen de ahí) */
  memorias?: { Text: string }[];
  /** Catálogo y grupos ya cargados por quien llama (evita repetir consultas) */
  ejercicios?: { ExerciciId: number; Nom: string; Archivat?: number | null; Unitat?: string | null; UsaPes?: number | null }[];
  muscleGroups?: { GrupMuscularId: number; Nom: string }[];
}

export async function cargarContextoBloque(db: D1Database, userId: number, o: OpcionesContextoBloque): Promise<ContextoBloque> {
  try {
    const { disponible, bloque, propuesta } = await cargarBloque(db, userId, o.hoy, o.nowSec);
    if (!disponible) return vacio(false);
    if (!bloque) return vacio(true, propuesta);

    const ex = o.ejercicios ?? ((await db.prepare('SELECT ExerciciId, Nom, Archivat, Unitat, UsaPes FROM Exercici WHERE UserId = ?').bind(userId).all<any>()).results ?? []);
    const gr = o.muscleGroups ?? ((await db.prepare('SELECT GrupMuscularId, Nom FROM GrupMuscular').all<any>()).results ?? []);
    const ejercicios = new Map<number, EjercicioNombre>(ex.map((r: any) => [Number(r.ExerciciId), { nombre: String(r.Nom), archivado: Number(r.Archivat) === 1, medida: medidaDe({ Unitat: r.Unitat, UsaPes: r.UsaPes }) }]));
    const grupos = new Map<number, string>(gr.map((r: any) => [Number(r.GrupMuscularId), String(r.Nom)]));

    const plan = bloque.plan;
    const desde = sumaDias(o.hoy, -42) < plan.semanas[0].lunes ? sumaDias(o.hoy, -42) : plan.semanas[0].lunes;
    const datos = await cargarDatosEstado(db, userId, { desdeDia: desde, tzOffsetMin: o.tzOffsetMin, excluirEntrenoId: o.excluirEntrenoId });
    const estado = estadoBloque({
      plan, meta: bloque, bloqueId: bloque.blockId, filas: datos.filas, entrenos: datos.entrenos, ultimoEntreno: datos.ultimoEntreno,
      catalogo: new Map([...ejercicios].map(([id, e]) => [id, { nombre: e.nombre, archivado: e.archivado }])), grupos, hoy: o.hoy, tzOffsetMin: o.tzOffsetMin,
    });

    const semanaObjetivo = estado.semana ?? (estado.fase === 'previo' ? plan.semanas[0] : null);
    const objetivos = new Map<number, ObjetivosEje>();
    if (semanaObjetivo) {
      const ejes = plan.sesiones.flatMap(s => s.ejes);
      const expo = await cargarExposiciones(db, userId, ejes.map(e => e.exerciseId), o.nowSec, o.excluirEntrenoId);
      const inc = incrementosDeMemoria(o.memorias ?? []);
      for (const e of ejes) {
        const info = ejercicios.get(e.exerciseId);
        if (!info || info.archivado) continue;
        objetivos.set(e.exerciseId, objetivosDelDia(e, info.nombre, info.medida, expo.get(e.exerciseId) ?? [], semanaObjetivo, {
          incrementos: inc, paronDias: estado.diasSinEntrenar, reentrada: plan.objetivo === 'reentrada' && semanaObjetivo.n === 1,
        }));
      }
    }
    return { disponible: true, bloque, propuesta, estado, semanaObjetivo, objetivos, ejercicios, grupos };
  } catch (e) {
    // Tablas o columnas de las migraciones 0020/0021 sin aplicar: el coach sigue funcionando sin bloques
    if (esErrorSinMigracion(e)) return vacio(false);
    throw e;
  }
}
