// Registro de consumo del entrenador IA por usuario (tabla CoachUsage, migración 0016). Solo cifras, nunca texto.
// Todas las lecturas van filtradas por UserId: un usuario solo ve sus propias filas.
import { addUsage, costeRealFiable, costeUsd, usdAEur, EMPTY_USAGE, findModel, type LlmProvider, type LlmUsage } from './llm';

/**
 * NOTA: la cifra es una ESTIMACION por debajo. Un turno que falla a mitad de stream no suma sus tokens (el proveedor sí los cobró)
 * y, si el runtime mata el isolate (waitUntil de ~30 s, cola), el `finally` no llega a registrar nada del trabajo.
 */
/** Acumulador de uso de un trabajo: envuelve el proveedor y suma cada llamada al modelo (también si el bucle falla a mitad). */
export function medirProveedor(provider: LlmProvider): { provider: LlmProvider; total: () => { usage: LlmUsage; calls: number } } {
  let usage = EMPTY_USAGE;
  let calls = 0;
  const envuelto: LlmProvider = {
    get name() { return provider.name; },
    get model() { return provider.model; },
    runTurn: async (input, onText) => {
      const turn = await provider.runTurn(input, onText);
      usage = addUsage(usage, turn.usage);
      calls++;
      return turn;
    },
  };
  return { provider: envuelto, total: () => ({ usage, calls }) };
}

export interface RegistroUso {
  userId: number;
  requestId?: string | null;
  /** Id del catálogo si se conoce; si no, el modelo real del proveedor */
  modelId: string;
  provider: string;
  usage: LlmUsage;
  calls: number;
  mode?: string | null;
  nowSec: number;
}

/** Inserta una fila de consumo. A prueba de fallos: nunca lanza (un fallo aquí no debe romper la respuesta del coach). */
export async function registrarUso(db: D1Database, r: RegistroUso): Promise<void> {
  try {
    if (r.calls <= 0) return;
    const { usage: u } = r;
    if (u.inputTokens + u.outputTokens + u.cacheReadTokens + u.cacheWriteTokens <= 0) return;
    const modelo = findModel(r.modelId);
    if (!modelo) console.warn(`[coach-usage] modelo sin tarifa en el catálogo: ${r.modelId}`);
    // Coste real de OpenRouter si cubre todos los turnos. Si no, estimación con el catálogo
    const real = costeRealFiable(u);
    const coste = real ? u.costeRealUsd! : modelo ? costeUsd(modelo, u) : 0;
    await db.prepare(
      'INSERT OR IGNORE INTO CoachUsage (UserId, RequestId, ModelId, Provider, InputTokens, OutputTokens, CacheReadTokens, CacheWriteTokens, Calls, CostUsd, CostEur, Mode, CreatedAt, CostReal) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
    ).bind(r.userId, r.requestId ?? null, r.modelId, r.provider, u.inputTokens, u.outputTokens, u.cacheReadTokens, u.cacheWriteTokens, r.calls, coste, usdAEur(coste), r.mode ?? null, r.nowSec, real ? 1 : 0).run();
  } catch (e) {
    console.warn('No se pudo registrar el consumo del coach:', e);
  }
}

export interface UsoModelo {
  modelId: string;
  consultas: number;
  llamadas: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  /** Suma de todos los tokens */
  tokens: number;
  /** Coste ESTIMADO en USD */
  costeUsd: number;
  costeEur: number;
  /** true solo si TODAS las filas del grupo traen el coste real del proveedor (si no, es estimado) */
  costeReal: boolean;
}
export interface UsoMes {
  /** YYYY-MM (UTC) */
  mes: string;
  consultas: number;
  tokens: number;
  costeUsd: number;
  costeEur: number;
  costeReal: boolean;
  modelos: UsoModelo[];
}
export interface ResumenUso {
  meses: UsoMes[];
  total: { consultas: number; tokens: number; costeUsd: number; costeEur: number; costeReal: boolean };
}

export const MESES_MAX = 60;

/** Inicio (segundos Unix, UTC) del mes de hace `meses - 1` meses: la ventana incluye el mes en curso. */
export function inicioVentana(nowSec: number, meses: number): number {
  const d = new Date(nowSec * 1000);
  return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - (meses - 1), 1) / 1000);
}

/** Consumo del propio usuario por mes y modelo en los últimos `meses` meses (mes en curso incluido), más recientes primero. */
export async function leerUso(db: D1Database, userId: number, meses: number, nowSec: number): Promise<ResumenUso> {
  const { results } = await db.prepare(
    `SELECT strftime('%Y-%m', CreatedAt, 'unixepoch') AS mes, ModelId AS modelId, COUNT(*) AS consultas, SUM(Calls) AS llamadas,
            SUM(InputTokens) AS inputTokens, SUM(OutputTokens) AS outputTokens, SUM(CacheReadTokens) AS cacheReadTokens,
            SUM(CacheWriteTokens) AS cacheWriteTokens, SUM(CostUsd) AS costeUsd, SUM(CostEur) AS costeEur, MIN(CostReal) AS costeReal
     FROM CoachUsage WHERE UserId = ? AND CreatedAt >= ? GROUP BY mes, ModelId ORDER BY mes DESC, ModelId ASC`
  ).bind(userId, inicioVentana(nowSec, meses)).all<any>();
  const porMes = new Map<string, UsoMes>();
  const total = { consultas: 0, tokens: 0, costeUsd: 0, costeEur: 0, costeReal: true };
  for (const r of results ?? []) {
    const tokens = Number(r.inputTokens) + Number(r.outputTokens) + Number(r.cacheReadTokens) + Number(r.cacheWriteTokens);
    const m: UsoModelo = {
      modelId: r.modelId, consultas: Number(r.consultas), llamadas: Number(r.llamadas),
      inputTokens: Number(r.inputTokens), outputTokens: Number(r.outputTokens),
      cacheReadTokens: Number(r.cacheReadTokens), cacheWriteTokens: Number(r.cacheWriteTokens),
      tokens, costeUsd: Number(r.costeUsd), costeEur: Number(r.costeEur), costeReal: Number(r.costeReal) === 1,
    };
    let mes = porMes.get(r.mes);
    if (!mes) { mes = { mes: r.mes, consultas: 0, tokens: 0, costeUsd: 0, costeEur: 0, costeReal: true, modelos: [] }; porMes.set(r.mes, mes); }
    mes.modelos.push(m);
    mes.consultas += m.consultas; mes.tokens += m.tokens; mes.costeUsd += m.costeUsd; mes.costeEur += m.costeEur; mes.costeReal &&= m.costeReal;
    total.consultas += m.consultas; total.tokens += m.tokens; total.costeUsd += m.costeUsd; total.costeEur += m.costeEur; total.costeReal &&= m.costeReal;
  }
  return { meses: [...porMes.values()], total };
}
