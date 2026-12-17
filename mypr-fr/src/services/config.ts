// Configuración de red del cliente.
//  - VITE_API_URL vacío ('') => mismo origen: la web en producción llama a /api/* y la Pages Function lo reenvía al Worker.
//  - VITE_API_URL con valor   => URL absoluta (desarrollo local, o la compilación del APK).
//  - Sin definir              => absoluta solo en desarrollo; en producción, mismo origen.
const definida = import.meta.env.VITE_API_URL as string | undefined;
export const API_URL: string = definida ?? (import.meta.env.DEV ? 'http://localhost:8787' : '');

/** Tipo de cliente que se anuncia al servidor (X-Cliente). 'web' activa la cookie de sesión; el APK compilará con 'apk'. */
export const CLIENTE: string = (import.meta.env.VITE_CLIENTE as string | undefined) || 'web';
