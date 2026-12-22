// Anima la entrada de la pantalla nueva. La navegación no espera a nada: la vista se monta al momento y solo se le pone una
// clase al contenedor, así que no hay toques bloqueados ni dos vistas vivas a la vez.
import { nextTick, onBeforeUnmount, type Ref } from 'vue';
import type { Router } from 'vue-router';
import { movimientoEntre, type Movimiento } from '../utils/movimiento';

const CLASES = ['mov-avanzar', 'mov-volver', 'mov-fundido'];
const posicionHistorial = (): number => Number((typeof window !== 'undefined' && window.history.state?.position) || 0);

export function useTransicionPantalla(router: Router, contenedor: Ref<HTMLElement | null>): void {
  let posicion = posicionHistorial();

  const aplicar = async (mov: Movimiento) => {
    await nextTick(); // la vista nueva ya está en el DOM y aún no se ha pintado
    const el = contenedor.value;
    if (!el || !mov) return;
    el.classList.remove(...CLASES);
    void el.offsetWidth; // reinicia la animación si la anterior seguía en marcha
    el.classList.add(`mov-${mov}`);
  };

  const quitar = router.afterEach((to, from, fallo) => {
    if (fallo) return;
    const nueva = posicionHistorial();
    const delta = nueva - posicion;
    posicion = nueva;
    // Sin componentes previos = carga inicial
    void aplicar(movimientoEntre(from.matched.length ? from : null, to, delta));
  });
  onBeforeUnmount(quitar);
}

/** Al acabar se quita la clase; no se escucha animationcancel, que llega tarde y borraría la de la navegación siguiente (solo por la animación del propio contenedor, no de sus hijos). */
export function limpiarTransicion(e: AnimationEvent): void {
  if (e.target === e.currentTarget) (e.currentTarget as HTMLElement).classList.remove(...CLASES);
}
