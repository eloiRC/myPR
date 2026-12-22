// Zonas del cuerpo de Comparar (docs/DISENO-estadisticas-comparar.md §4.6). Se asignan por NOMBRE normalizado del grupo
// muscular (sin acentos, en minúsculas), sin depender de ids y aceptando las grafías históricas.
// Propio de Comparar: no existe src/estadisticas/zonas.ts (A1 no lo creó); si algún día se crea, unificar.

export interface Zona { id: string; nombre: string; patron: RegExp }

/** En el orden del radar (sentido de las agujas del reloj). */
export const ZONAS: readonly Zona[] = [
  { id: 'pecho', nombre: 'Pecho', patron: /pector|pecho/ },
  { id: 'hombros', nombre: 'Hombros', patron: /hombro|deltoid/ },
  { id: 'brazos', nombre: 'Brazos', patron: /bicep|tricep|antebraz/ },
  { id: 'core', nombre: 'Core', patron: /core|abdom|oblicu/ },
  { id: 'cuadriceps', nombre: 'Cuádriceps', patron: /quadri|cuadri/ },
  { id: 'gemelos', nombre: 'Gemelos', patron: /bessons|gemel|soleo/ },
  { id: 'femoral_gluteo', nombre: 'Femoral y glúteo', patron: /femor|isquio|glut|gltui|abductor|aductor/ },
  { id: 'espalda', nombre: 'Espalda', patron: /dorsal|espalda|trapez|trapec|lumbar/ },
];

export const ZONA_OTROS = { id: 'otros', nombre: 'Otros' } as const;

/** Id de la zona de un grupo muscular; `otros` si no encaja. */
export function zonaDeGrupo(nombre: string): string {
  const n = nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return ZONAS.find((z) => z.patron.test(n))?.id ?? ZONA_OTROS.id;
}
