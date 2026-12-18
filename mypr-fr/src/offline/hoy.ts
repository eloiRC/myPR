// Entreno de hoy: uno por día local. El clientId se guarda en `meta`, así que reabrir la pantalla sin red
// (o dos veces seguidas) nunca crea un segundo entreno.
import { elegirEntrenoActual } from '../utils/entreno';
import type { OfflineDb } from './db';
import { aplicarCola, detalleEntreno, listaEntrenos } from './leer';
import { crearOperacion, nuevaAltaEntreno } from './outbox';
import { nuevoClientId, nuevoIdLocal } from './ids';

export interface RegistroHoy {
  /** Día local AAAA-MM-DD */
  dia: string;
  /** clientId con el que se creó (vacío si se adoptó un entreno que ya existía) */
  clientId: string;
  /** Id local (negativo) o, si se adoptó uno existente, su id real */
  localId: number;
  adoptado?: boolean;
}

export interface EntrenoDeHoy {
  /** Id a usar en la ruta: el real si ya se confirmó; si no, el local */
  entrenoId: number;
  clientId: string;
  dia: string;
  /** true si esta llamada ha encolado un alta nueva */
  creado: boolean;
  /** true si el alta de hoy sigue en la cola pero acabó en conflicto: no se crea otro, la interfaz debe ofrecer «Reintentar» */
  enConflicto?: boolean;
}

export function diaLocal(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** clientId (y id local) del entreno de hoy: se crea una vez por día y se conserva. No encola nada. */
export async function entrenoDeHoyClientId(db: OfflineDb, ahoraMs: number = Date.now()): Promise<RegistroHoy> {
  return db.transaccion(ctx => {
    const dia = diaLocal(ahoraMs);
    const reg = ctx.metaActual['entrenoHoy'] as RegistroHoy | undefined;
    if (reg && reg.dia === dia) return reg;
    const nuevo: RegistroHoy = { dia, clientId: nuevoClientId(), localId: nuevoIdLocal(ahoraMs) };
    ctx.meta['entrenoHoy'] = nuevo;
    return nuevo;
  }, { snapshot: false });
}

/**
 * Devuelve el entreno de hoy, encolando su alta solo si no existe ya (ni en la instantánea ni en la cola).
 * Todo en una transacción: dos pestañas o dos llamadas seguidas obtienen el mismo.
 */
export async function asegurarEntrenoDeHoy(db: OfflineDb, o: { ahoraMs?: number; userId?: number; nomLocal?: string } = {}): Promise<EntrenoDeHoy> {
  const ahoraMs = o.ahoraMs ?? Date.now();
  return db.transaccion(ctx => {
    const dia = diaLocal(ahoraMs);
    const vista = aplicarCola(ctx.snapshot, ctx.ops, ctx.mapa, o.userId ?? 0);
    const reg = ctx.metaActual['entrenoHoy'] as RegistroHoy | undefined;

    if (reg && reg.dia === dia) {
      const id = ctx.mapa.entrenos[String(reg.localId)] ?? reg.localId;
      if (detalleEntreno(vista, id, ctx.mapa)) return { entrenoId: id, clientId: reg.clientId, dia, creado: false };
      // Su alta sigue en la cola (en conflicto, no aplicada a la vista): no se crea un segundo entreno de hoy
      const alta = reg.clientId ? ctx.ops.find(o => o.kind === 'crearEntreno' && o.clientId === reg.clientId) : undefined;
      if (alta) return { entrenoId: reg.localId, clientId: reg.clientId, dia, creado: false, enConflicto: alta.state === 'conflict' };
    }
    // ¿Hay ya un entreno de hoy (creado en otro dispositivo, o a mano)? Se adopta
    const existente = elegirEntrenoActual(listaEntrenos(vista), Math.floor(ahoraMs / 1000));
    if (existente !== null) {
      ctx.meta['entrenoHoy'] = { dia, clientId: '', localId: existente, adoptado: true } satisfies RegistroHoy;
      return { entrenoId: existente, clientId: '', dia, creado: false };
    }
    const alta = nuevaAltaEntreno({ ahoraMs, nomLocal: o.nomLocal });
    const op = crearOperacion(alta, ahoraMs);
    ctx.ponerOps.push(op);
    ctx.meta['entrenoHoy'] = { dia, clientId: alta.clientId, localId: alta.localId } satisfies RegistroHoy;
    return { entrenoId: alta.localId, clientId: alta.clientId, dia, creado: true };
  }, { snapshot: true });
}
