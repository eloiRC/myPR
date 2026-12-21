import { ref } from 'vue';

// RIR (repeticiones en reserva) opcional por serie. El ajuste «Preguntar RIR al marcar» es local del dispositivo
// (localStorage, no va al servidor) y por defecto está ACTIVADO.
export const CLAVE_PREGUNTAR_RIR = 'mypr_preguntar_rir';

/** Opciones rápidas: 4 representa «4 o más». */
export const RIR_OPCIONES: readonly { valor: number; etiqueta: string; aria: string }[] = [
  { valor: 0, etiqueta: '0', aria: 'RIR 0, al fallo' },
  { valor: 1, etiqueta: '1', aria: 'RIR 1' },
  { valor: 2, etiqueta: '2', aria: 'RIR 2' },
  { valor: 3, etiqueta: '3', aria: 'RIR 3' },
  { valor: 4, etiqueta: '4+', aria: 'RIR 4 o más' },
];

/**
 * El RIR solo tiene sentido en ejercicios de repeticiones. En segundos ('s') o metros ('m') no está claro qué contar:
 * ni se muestra el selector ni se pregunta (la serie queda sin dato y el entrenador asume el RIR habitual).
 */
export const admiteRirUnitat = (unitat: string | null | undefined): boolean => unitat !== 's' && unitat !== 'm';

const leer = (): boolean => {
  try { return localStorage.getItem(CLAVE_PREGUNTAR_RIR) !== '0'; } catch { return true; }
};

const preguntar = ref(leer());

/** Texto para pintar el RIR guardado de una serie («RIR 2»); '' si no hay dato */
export function textoRir(rir: number | null | undefined): string {
  if (rir === null || rir === undefined || !Number.isFinite(Number(rir))) return '';
  const n = Number(rir);
  return n === 4 ? 'RIR 4+' : `RIR ${n}`;
}

export function usePreguntarRir() {
  const set = (v: boolean) => {
    preguntar.value = v;
    try { localStorage.setItem(CLAVE_PREGUNTAR_RIR, v ? '1' : '0'); } catch { /* sin almacenamiento: solo vale en esta sesión */ }
  };
  return { preguntarRir: preguntar, setPreguntarRir: set };
}
