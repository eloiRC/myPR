// Tipos de la capa offline: filas del servidor (espejo de lo que devuelve la API), operaciones de la cola y estado.

export interface EntrenoRow {
  EntrenoId: number;
  UserId: number;
  Data: number;
  /** En unidades del servidor (SUM(Series.Carga)); las vistas lo dividen entre 1000 */
  CargaTotal: number;
  Nom: string;
  Descripcio: string | null;
  Puntuacio: number | null;
  /** Solo cliente: creado o modificado sin confirmar por el servidor */
  Pendiente?: boolean;
}

export interface SerieRow {
  SerieId: number;
  UserId: number;
  EntrenoId: number;
  ExerciciId: number;
  Kg: number;
  Reps: number;
  Carga: number;
  PR: boolean;
  Completada?: number;
  DescansoSeg?: number | null;
  /** RIR (repeticiones en reserva) opcional, 0-10; null o ausente = sin dato */
  Rir?: number | null;
  Data: number;
  Orden?: number;
  /** Solo cliente: operación sin confirmar */
  Pendiente?: boolean;
  /** Solo cliente: la marca supera Exercici.PR de la instantánea (se confirma con la respuesta del servidor) */
  PosibleRecord?: boolean;
}

export interface EjercicioRow {
  ExerciciId: number;
  Nom: string;
  UserId?: number;
  PR: number;
  DescansoSeg?: number | null;
  Unitat?: string | null;
  UsaPes?: number | null;
  [k: string]: unknown;
}

export interface GrupoRow { GrupMuscularId: number; Nom: string; [k: string]: unknown }

export interface Snapshot {
  ejercicios: EjercicioRow[];
  grupos: GrupoRow[];
  /** Últimos 60 días */
  entrenos: EntrenoRow[];
  /** Series de los entrenos de `entrenos` cuyo detalle se ha descargado */
  series: SerieRow[];
  ajustes: unknown | null;
  resumen: unknown | null;
  /** Entrenos (id → marca de tiempo en s) cuyo detalle completo (series) se descargó o se creó aquí: sin esto, «0 series» no es fiable */
  detalle?: Record<string, number>;
  /** Marca de tiempo (ms) de la última escritura de cada parte */
  actualizado: Partial<Record<KindSnapshot, number>>;
}

export type KindSnapshot = 'ejercicios' | 'grupos' | 'entrenos' | 'ajustes' | 'resumen';

/** Referencias de ids locales (negativos) → ids reales, persistidas en `meta` */
export interface MapaIds {
  entrenos: Record<string, number>;
  series: Record<string, number>;
}

// ---------- Operaciones ----------

export type EstadoOp = 'pending' | 'sending' | 'conflict';

interface OpBase {
  /** Identificador único de la operación (no es el clientId) */
  id: string;
  /** Orden de la cola (clave del almacén; lo asigna IndexedDB) */
  seq?: number;
  createdAt: number;
  attempts: number;
  state: EstadoOp;
  lastError?: string;
  /** No enviar antes de este instante (ms). Para el borrado con «deshacer» */
  noAntesDe?: number;
  /** Errores 5xx consecutivos de esta operación (a los 10 pasa a conflicto) */
  fallos5xx?: number;
  /** Si está en conflicto por culpa de otra operación (id de la operación de la que depende) */
  bloqueadaPor?: string;
}

export interface OpCrearEntreno extends OpBase {
  kind: 'crearEntreno';
  clientId: string;
  /** Id local (negativo) con el que lo ve la interfaz */
  localId: number;
  /** Momento de creación en segundos Unix */
  data: number;
  /** Nombre provisional para mostrar */
  nomLocal?: string;
}
export interface OpEditarEntreno extends OpBase {
  kind: 'editarEntreno';
  entrenoId: number;
  nom?: string;
  descripcio: string;
  puntuacio: number;
}
export interface OpBorrarEntreno extends OpBase { kind: 'borrarEntreno'; entrenoId: number }
export interface OpCrearSerie extends OpBase {
  kind: 'crearSerie';
  clientId: string;
  localId: number;
  /** Id real o local del entreno */
  entrenoId: number;
  exerciciId: number;
  kg: number;
  reps: number;
  descansoSeg?: number | null;
  data: number;
}
export interface OpEditarSerie extends OpBase {
  kind: 'editarSerie';
  serieId: number;
  entrenoId: number;
  exerciciId: number;
  kg: number;
  reps: number;
  descansoSeg?: number | null;
}
export interface OpBorrarSerie extends OpBase { kind: 'borrarSerie'; serieId: number; entrenoId: number }
export interface OpMarcarSerie extends OpBase {
  kind: 'marcarSerieCompletada';
  serieId: number;
  entrenoId: number;
  completada: boolean;
  /** Valor antes del primer cambio pendiente: si el valor final coincide, la operación se anula */
  previa?: boolean;
  /** RIR opcional (0-10). Ausente = no tocar (los clientes y colas antiguas no lo traen); null = borrar */
  rir?: number | null;
  /** Instante real (ms epoch) en que se marcó como hecha. Ausente = sin dato (colas y clientes antiguos); al desmarcar no existe */
  fetaEl?: number;
}
export interface OpFijarOrden extends OpBase { kind: 'fijarOrdenSeries'; entrenoId: number; serieIds: number[] }

export type Operacion =
  | OpCrearEntreno | OpEditarEntreno | OpBorrarEntreno
  | OpCrearSerie | OpEditarSerie | OpBorrarSerie | OpMarcarSerie | OpFijarOrden;

export type KindOp = Operacion['kind'];

type Sin<T, K extends string> = T extends unknown ? Omit<T, K> : never;
/** Lo que pasa quien encola: el resto lo rellena la cola */
export type NuevaOperacion = Sin<Operacion, 'id' | 'seq' | 'createdAt' | 'attempts' | 'state' | 'lastError' | 'fallos5xx' | 'bloqueadaPor'>;

// ---------- Estado de la cola ----------

export type EstadoSync = 'idle' | 'sending' | 'offline' | 'paused';

export interface EstadoCola {
  status: EstadoSync;
  /** Operaciones pendientes o en envío (no cuenta los conflictos) */
  pendingCount: number;
  conflicts: Operacion[];
  /** Último envío correcto (ms) */
  lastSync: number | null;
  /** `offline`: cola persistente en IndexedDB; `solo-linea`: sin IndexedDB, las escrituras se mandan directas y no se guardan */
  modo: ModoCola;
  /** Por qué está en pausa (`status === 'paused'`) */
  pausaMotivo: 'auth' | 'descartes' | null;
  /** Operaciones descartadas por el servidor (404 de la API) desde que se creó la base; para avisar al usuario */
  descartadas: number;
  /** La conexión a IndexedDB se perdió o hay otra pestaña con una versión distinta: conviene recargar */
  avisoDb: 'blocked' | 'blocking' | 'terminated' | null;
}

export type ModoCola = 'offline' | 'solo-linea';
