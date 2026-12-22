// Interruptor de desarrollo del simulador de Comparar. Solo se importa con `import.meta.env.DEV`.
// `?sim=<escenario>` en la URL lo activa y lo recuerda en sessionStorage (solo el nombre del escenario, nunca datos); `?sim=off` lo apaga.
let escenario: string | null | undefined;

export function simulacionActiva(): boolean { return escenarioSimulado() !== null; }

export function escenarioSimulado(): string | null {
  if (escenario !== undefined) return escenario;
  try {
    const q = new URLSearchParams(window.location.search).get('sim');
    if (q === 'off') sessionStorage.removeItem('mypr_cmp_sim');
    else if (q) sessionStorage.setItem('mypr_cmp_sim', q);
    escenario = sessionStorage.getItem('mypr_cmp_sim');
  } catch { escenario = null; }
  return escenario;
}
