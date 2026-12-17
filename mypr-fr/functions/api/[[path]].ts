// Pages Function: proxy de /api/* hacia el Worker `mypr` por service binding (`API`, ver wrangler.jsonc).
// Así la web llama a su propio origen (sin CORS, cookie de primera parte) y D1, colas y el consumidor del coach
// se quedan en el Worker. Las rutas del Worker ya empiezan por /api/, así que se reenvía la misma petición tal cual:
// método, cabeceras, cuerpo (en streaming) y URL.
interface Env {
  API: { fetch(request: Request): Promise<Response> };
}

export const onRequest = (context: { request: Request; env: Env }): Promise<Response> =>
  context.env.API.fetch(context.request);
