import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ApiError } from '../services/api';

const pedirEstado = vi.fn();
const pedirDatos = vi.fn();
const terminarRelacion = vi.fn();
const confirmarRelacion = vi.fn();
vi.mock('../services/comparar', () => ({
  pedirEstado: (...a: unknown[]) => pedirEstado(...a), pedirDatos: (...a: unknown[]) => pedirDatos(...a),
  crearInvitacion: vi.fn(), probarCodigo: vi.fn(), aceptarCodigo: vi.fn(), confirmarRelacion: (...a: unknown[]) => confirmarRelacion(...a), cambiarMarcas: vi.fn(), terminarRelacion: (...a: unknown[]) => terminarRelacion(...a), guardarApodo: vi.fn(),
}));
const { useComparar, limpiarComparar, motivoFallo, errorDeAccion } = await import('../composables/useComparar');

const rel = (id = 'r1') => ({ id, estado: 'activa' as const, rol: 'invita' as const, apodo: 'Marta', misMarcas: true, marcasActivas: true, caducaEn: null });
const cmpDatos = (n = 'Marta') => ({ otroApodo: n, periodo: { desde: '2026-09-28', hasta: '2026-12-20', semanas: 12, recortado: false }, disponibleDesde: null, constancia: null, ritmo: null, zonas: [], ejercicios: null, juntos: null });

beforeEach(() => { limpiarComparar(); pedirEstado.mockReset(); pedirDatos.mockReset(); terminarRelacion.mockReset(); confirmarRelacion.mockReset(); localStorage.clear(); });

describe('useComparar', () => {
  it('limpiar vacía el estado en memoria y descarta respuestas en vuelo', async () => {
    const c = useComparar();
    pedirEstado.mockResolvedValue({ apodo: 'Eloi', relaciones: [rel()] });
    await c.cargarEstado();
    pedirDatos.mockResolvedValue(cmpDatos());
    await c.cargarDatos({ semanas: 12 });
    expect(c.datos.value?.otroApodo).toBe('Marta');
    let soltar!: (v: unknown) => void;
    pedirDatos.mockReturnValue(new Promise((r) => { soltar = r; }));
    const p = c.cargarDatos({ semanas: 4 });
    c.limpiar();
    expect(c.datos.value).toBeNull();
    expect(c.estado.value).toBeNull();
    expect(c.seleccion.value).toBeNull();
    soltar(cmpDatos('Otra'));
    await p;
    expect(c.datos.value).toBeNull(); // la respuesta atrasada no resucita datos
  });

  it('una respuesta atrasada de otro período se ignora', async () => {
    const c = useComparar();
    pedirEstado.mockResolvedValue({ apodo: 'Eloi', relaciones: [rel()] });
    await c.cargarEstado();
    let soltarVieja!: (v: unknown) => void;
    pedirDatos.mockReturnValueOnce(new Promise((r) => { soltarVieja = r; }));
    const vieja = c.cargarDatos({ semanas: 4 });
    pedirDatos.mockResolvedValueOnce(cmpDatos('Nueva'));
    await c.cargarDatos({ semanas: 12 });
    soltarVieja(cmpDatos('Vieja'));
    await vieja;
    expect(c.datos.value?.otroApodo).toBe('Nueva');
  });

  it('nada de la otra persona llega a localStorage', async () => {
    const c = useComparar();
    pedirEstado.mockResolvedValue({ apodo: 'Eloi', relaciones: [rel()] });
    pedirDatos.mockResolvedValue(cmpDatos());
    await c.cargarEstado();
    await c.cargarDatos({ semanas: 12 });
    expect(localStorage.length).toBe(0);
  });

  it('un 404 en datos vuelve al inicio con el aviso y recarga el estado', async () => {
    const c = useComparar();
    pedirEstado.mockResolvedValueOnce({ apodo: 'Eloi', relaciones: [rel()] });
    await c.cargarEstado();
    pedirDatos.mockRejectedValue(new ApiError('http', 'No encontrado', 404, true));
    pedirEstado.mockResolvedValueOnce({ apodo: 'Eloi', relaciones: [] });
    await c.cargarDatos({ semanas: 12 });
    expect(c.avisoDesaparecida.value).toBe(true);
    expect(c.activas.value).toHaveLength(0);
    expect(c.datos.value).toBeNull();
  });

  it('sin red o con el Worker sin desplegar, el fallo es el que toca', async () => {
    const c = useComparar();
    pedirEstado.mockRejectedValue(new ApiError('red', 'Sin conexión con el servidor.'));
    await c.cargarEstado();
    expect(c.falloEstado.value).toBe('red');
    pedirEstado.mockRejectedValue(new ApiError('http', 'Comparar aún no está disponible', 503, true));
    await c.cargarEstado();
    expect(c.falloEstado.value).toBe('pronto');
    pedirEstado.mockRejectedValue(new ApiError('http', 'No encontrado', 404, false));
    await c.cargarEstado();
    expect(c.falloEstado.value).toBe('pronto'); // Worker antiguo: la ruta no existe
  });

  it('la selección que ya no existe vuelve a la primera relación activa', async () => {
    const c = useComparar();
    pedirEstado.mockResolvedValue({ apodo: 'Eloi', relaciones: [rel('a'), rel('b')] });
    await c.cargarEstado();
    c.seleccionar('b');
    expect(c.relacionActual.value?.id).toBe('b');
    pedirEstado.mockResolvedValue({ apodo: 'Eloi', relaciones: [rel('a')] });
    await c.cargarEstado();
    expect(c.relacionActual.value?.id).toBe('a');
  });
});

describe('errores de acciones (por status y motivo, nunca por el texto)', () => {
  const e = (status: number, motivo: string | null, msg = 'x', seg: number | null = null) => new ApiError('http', msg, status, true, motivo, seg);
  it('409 con motivo', () => {
    expect(errorDeAccion(e(409, 'propio')).mensaje).toBe('Ese código es tuyo: envíaselo a la otra persona.');
    expect(errorDeAccion(e(409, 'pareja')).tipo).toBe('pareja');
    expect(errorDeAccion(e(409, 'limite_abiertos')).mensaje).toMatch(/3 códigos abiertos/);
    expect(errorDeAccion(e(409, 'limite_diario')).mensaje).toMatch(/Prueba mañana/);
    expect(errorDeAccion(e(409, 'limite_relaciones')).mensaje).toMatch(/máximo es 10/);
    expect(errorDeAccion(e(409, 'estado'), 'relacion')).toEqual({ tipo: 'estado', mensaje: '' });
    expect(errorDeAccion(e(409, 'marcas_espera', 'x', 7200), 'relacion').mensaje).toMatch(/volver a activarlas en 2 h/);
  });
  it('404 según el contexto, 403, 429, 400 y 503', () => {
    expect(errorDeAccion(e(404, 'invalido', 'SQLITE_ERROR')).mensaje).toBe('Ese código no vale o ha caducado. Pide uno nuevo.');
    expect(errorDeAccion(e(404, null), 'relacion').mensaje).toBe('Esta conexión ya no está disponible.');
    expect(errorDeAccion(e(403, null), 'relacion').mensaje).toMatch(/quien envió el código/);
    expect(errorDeAccion(e(429, null, 'x', 600)).mensaje).toBe('Demasiados intentos. Prueba dentro de 10 min.');
    expect(errorDeAccion(e(400, null)).mensaje).toMatch(/apodo/);
    expect(errorDeAccion(e(503, null)).mensaje).toMatch(/en breve/);
    expect(errorDeAccion(new ApiError('red', 'x')).tipo).toBe('red');
  });
  it('un texto engañoso no cambia la decisión', () => {
    expect(errorDeAccion(e(409, 'limite_diario', 'Ese código es tuyo')).mensaje).toMatch(/mañana/);
    expect(motivoFallo(new Error('x'))).toBe('error');
    expect(motivoFallo(e(429, 'uso'))).toBe('uso');
  });
});

describe('sesión y acciones en vuelo', () => {
  it('terminar con 404 es un éxito (ya estaba terminada) y quita la relación', async () => {
    const c = useComparar();
    pedirEstado.mockResolvedValue({ apodo: 'Eloi', relaciones: [rel('a'), rel('b')] });
    await c.cargarEstado();
    terminarRelacion.mockRejectedValue(new ApiError('http', 'No encontrado', 404, true));
    pedirEstado.mockResolvedValue({ apodo: 'Eloi', relaciones: [rel('b')] });
    await expect(c.terminar('a')).resolves.toBeUndefined();
    expect(c.activas.value.map((r) => r.id)).toEqual(['b']);
  });
  it('terminar la relación implícita no deja datos de una persona bajo el nombre de otra', async () => {
    const c = useComparar();
    pedirEstado.mockResolvedValue({ apodo: 'Eloi', relaciones: [rel('a'), rel('b')] });
    await c.cargarEstado();
    pedirDatos.mockResolvedValue(cmpDatos('Marta'));
    await c.cargarDatos({ semanas: 12 });
    expect(c.datos.value?.otroApodo).toBe('Marta');
    terminarRelacion.mockResolvedValue({ ok: true });
    pedirEstado.mockResolvedValue({ apodo: 'Eloi', relaciones: [rel('b')] });
    await c.terminar('a');
    expect(c.relacionActual.value?.id).toBe('b');
    expect(c.datos.value).toBeNull();
  });
  it('una acción en vuelo no vuelve a llenar el estado tras limpiar', async () => {
    const c = useComparar();
    let soltar!: () => void;
    confirmarRelacion.mockReturnValue(new Promise<void>((r) => { soltar = r; }));
    pedirEstado.mockResolvedValue({ apodo: 'Eloi', relaciones: [rel()] });
    const p = c.confirmar('r1');
    c.limpiar();
    soltar();
    await p;
    expect(c.estado.value).toBeNull();
    expect(pedirEstado).not.toHaveBeenCalled();
  });
  it('renovar el token no vacía; cambiar de usuario sí, también en una segunda visita', async () => {
    const { setActivePinia, createPinia } = await import('pinia');
    setActivePinia(createPinia());
    const { useAuthStore } = await import('../stores/auth');
    const auth = useAuthStore();
    auth.userId = '1';
    const c = useComparar();
    pedirEstado.mockResolvedValue({ apodo: 'Eloi', relaciones: [rel()] });
    await c.cargarEstado();
    auth.token = 'token-renovado';
    expect(c.estado.value).not.toBeNull();
    auth.userId = '2';
    expect(c.estado.value).toBeNull();
    await c.cargarEstado();
    const c2 = useComparar(); // otra visita: el vigilante sigue vivo
    auth.userId = null;
    expect(c2.estado.value).toBeNull();
  });
  it('un 429 de datos guarda la espera', async () => {
    const c = useComparar();
    pedirEstado.mockResolvedValue({ apodo: 'Eloi', relaciones: [rel()] });
    await c.cargarEstado();
    pedirDatos.mockRejectedValue(new ApiError('http', 'x', 429, true, 'uso', 600));
    await c.cargarDatos({ semanas: 12 });
    expect(c.falloDatos.value).toBe('uso');
    expect(c.esperaDatosSeg.value).toBe(600);
  });
});
