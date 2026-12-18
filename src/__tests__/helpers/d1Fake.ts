// D1 de pruebas sobre SQLite en memoria (node:sqlite). Solo lo que usa el código: prepare/bind/run/first/all/batch.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

type Fila = Record<string, unknown>;

class Sentencia {
  private args: unknown[] = [];
  constructor(private db: any, readonly sql: string) {}
  bind(...args: unknown[]) {
    this.args = args;
    return this;
  }
  private stmt() {
    return this.db.prepare(this.sql);
  }
  async run() {
    return this.runSync();
  }
  runSync() {
    const s = this.stmt();
    const esLectura = /^\s*(select|with)\b/i.test(this.sql) || /\breturning\b/i.test(this.sql);
    if (esLectura) {
      const results = s.all(...this.args) as Fila[];
      return { results, success: true, meta: { changes: 0 } };
    }
    const r = s.run(...this.args);
    return { results: [], success: true, meta: { changes: Number(r.changes) } };
  }
  async first() {
    return (this.stmt().get(...this.args) as Fila | undefined) ?? null;
  }
  async all() {
    return { results: this.stmt().all(...this.args) as Fila[], success: true };
  }
}

export function crearD1(migracionesSql: string[]) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(':memory:');
  for (const sql of migracionesSql) db.exec(sql);
  return {
    prepare: (sql: string) => new Sentencia(db, sql),
    // Como D1: el batch es una transacción (todo o nada) y no se intercala con otras peticiones (síncrono)
    async batch(sentencias: Sentencia[]) {
      db.exec('BEGIN');
      try {
        const salida = sentencias.map((s) => s.runSync());
        db.exec('COMMIT');
        return salida;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
    exec: async (sql: string) => db.exec(sql),
    _db: db,
  } as any;
}
