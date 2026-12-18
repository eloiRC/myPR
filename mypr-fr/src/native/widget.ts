// Ajustes del widget de Android del entreno (plugin Kotlin `Widget`). En la web no hay widget: no se muestra nada.
// Solo importa vue y @capacitor/core, como haptico.ts.
import { ref, readonly } from 'vue';
import { Capacitor, registerPlugin } from '@capacitor/core';

export const CLAVE_OCULTAR_PESOS = 'mypr_widget_ocultar_pesos';

export interface PluginWidget {
  configurar(o: { ocultarPesos: boolean }): Promise<unknown>;
  ajustes(): Promise<unknown>;
}

export interface DepsWidget {
  /** Plugin nativo (APK) o null en la web */
  plugin: PluginWidget | null;
  leer: () => string | null;
  guardar: (v: string) => void;
}

/** Lo que devuelve el plugin: solo un `ocultarPesos` booleano cuenta; null si no es válido. */
export const normalizarAjustes = (r: unknown): boolean | null => {
  if (!r || typeof r !== 'object') return null;
  const v = (r as Record<string, unknown>).ocultarPesos;
  return typeof v === 'boolean' ? v : null;
};

export function crearAjustesWidget(d: DepsWidget) {
  // Por defecto desactivado. El valor nativo manda (lo lee el widget con la app cerrada); lo local es solo el primer pintado
  const ocultarRef = ref(d.leer() === '1');

  // Un cambio del usuario hecho mientras la lectura estaba en vuelo gana a esa lectura (que ya es vieja)
  let cambios = 0;

  const sincronizar = async () => {
    if (!d.plugin) return;
    const antes = cambios;
    try {
      const nativo = normalizarAjustes(await d.plugin.ajustes());
      if (nativo === null || antes !== cambios) return;
      ocultarRef.value = nativo;
      try { d.guardar(nativo ? '1' : '0'); } catch { /* sin almacenamiento */ }
    } catch { /* plugin no disponible */ }
  };
  void sincronizar();

  return {
    /** true solo en el APK: en la web no hay widget que ajustar */
    nativo: d.plugin !== null,
    ocultarPesos: readonly(ocultarRef),
    /** Vuelve a leer el ajuste nativo (p. ej. al abrir Perfil) */
    sincronizar,
    async setOcultarPesos(v: boolean): Promise<void> {
      cambios++;
      ocultarRef.value = v;
      try { d.guardar(v ? '1' : '0'); } catch { /* sin almacenamiento */ }
      try { await d.plugin?.configurar({ ocultarPesos: v }); } catch { /* el widget se actualizará en la próxima sincronización */ }
    },
  };
}

export type AjustesWidget = ReturnType<typeof crearAjustesWidget>;

const leerLocal = (): string | null => {
  try { return localStorage.getItem(CLAVE_OCULTAR_PESOS); } catch { return null; }
};

export const ajustesWidget: AjustesWidget = crearAjustesWidget({
  plugin: Capacitor.isNativePlatform() ? registerPlugin<PluginWidget>('Widget') : null,
  leer: leerLocal,
  guardar: (v) => { try { localStorage.setItem(CLAVE_OCULTAR_PESOS, v); } catch { /* sin almacenamiento */ } },
});
