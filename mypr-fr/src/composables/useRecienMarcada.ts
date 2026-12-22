// Serie que el usuario acaba de marcar como hecha: solo esa dibuja su check. Dura lo justo y se olvida, para que no se repita
// al volver a montar la fila o la tarjeta (cambio de modo, deslizar, abrir el entreno).
import { getCurrentScope, onScopeDispose, ref } from 'vue';

export const MARCA_ANIMADA_MS = 500;

/** Solo se anima el paso de «no hecha» a «hecha» hecho por el usuario en esta pantalla. */
export const animaMarca = (antes: boolean, ahora: boolean, porUsuario: boolean): boolean => porUsuario && !antes && ahora;

export function useRecienMarcada() {
  const recien = ref<number | null>(null);
  let timer: ReturnType<typeof setTimeout> | null = null;
  const olvidar = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    recien.value = null;
  };
  const anotar = (serieId: number, antes: boolean, ahora: boolean, porUsuario: boolean) => {
    if (animaMarca(antes, ahora, porUsuario)) {
      olvidar();
      recien.value = serieId;
      timer = setTimeout(olvidar, MARCA_ANIMADA_MS);
    } else if (recien.value === serieId) olvidar();
  };
  if (getCurrentScope()) onScopeDispose(olvidar);
  return { recien, anotar, olvidar };
}
