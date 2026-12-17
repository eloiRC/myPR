// Pila de hojas abiertas: solo la superior reacciona a Escape y el bloqueo de scroll
// del fondo se mantiene mientras quede alguna abierta.
const pila: symbol[] = [];

/** Registra una hoja como abierta (queda arriba). Devuelve su identificador. */
export function abrirHoja(): symbol {
  const id = Symbol('hoja');
  pila.push(id);
  return id;
}

/** Quita una hoja de la pila (idempotente). Devuelve cuántas quedan abiertas. */
export function cerrarHoja(id: symbol): number {
  const i = pila.indexOf(id);
  if (i !== -1) pila.splice(i, 1);
  return pila.length;
}

export function esHojaSuperior(id: symbol): boolean {
  return pila.length > 0 && pila[pila.length - 1] === id;
}

export function hojasAbiertas(): number {
  return pila.length;
}

/** Solo para tests. */
export function _vaciarPila(): void {
  pila.length = 0;
}
