# Coach v2: datos de precios, búsqueda web y uso real (2026-12-19)

Material de apoyo de `docs/PLAN-coach-v2.md`. Todo leído hoy, 2026-12-19. Precios en USD por 1M tokens salvo que se indique otra cosa.

## 1. Anthropic (API directa)

Fuente: https://platform.claude.com/docs/en/about-claude/pricing (leída 2026-12-19).

| Modelo | Entrada | Escritura caché 5 min | Lectura caché | Salida | Notas |
|---|---|---|---|---|---|
| Claude Haiku 5.5 (prompt ≤100K) | 0,10 | 0,125 | 0,01 | 0,50 | Por encima de 100K tokens de prompt: 0,50 / 0,625 / 0,05 / 2,50 |
| Claude Sonnet 5.5 | 2 | 2,50 | 0,10 (0,05×) | 10 | |
| Claude Opus 5.5 | 4 | 5 | 0,20 (0,05×) | 20 | |
| Claude Fable 5.2 | 8 | 10 | 0,20 | 40 | Referencia, no candidato |

- Herramienta `web_search`: **10 USD por 1.000 búsquedas** más los tokens de los resultados, que cuentan como entrada en ese turno y en los siguientes. Una búsqueda fallida no se cobra.
- `web_fetch`: sin cargo extra, solo tokens (`max_content_tokens` para acotarlo).
- Los modelos 4.7 y posteriores usan un tokenizador que produce ~30 % más tokens para el mismo texto.
- Con herramientas (`tool_choice: auto`), Haiku 5.5 y Sonnet 5.5 añaden 286 tokens de prompt de sistema.

Fuente: https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool (leída 2026-12-19).

- Versiones: `web_search_20250305` (básica), `web_search_20260209` (filtrado dinámico con ejecución de código, gratis si va con la búsqueda), `web_search_20260318` (añade `response_inclusion`).
- Modelos admitidos: entre otros `claude-haiku-5-5`, `claude-sonnet-5-5` y `claude-opus-5-5`.
- Parámetros: `max_uses` (tope de búsquedas por turno), `allowed_domains` o `blocked_domains` (no los dos a la vez), `user_location`, `allowed_callers` (`["direct"]` desactiva el filtrado dinámico).
- Respuesta: bloques `server_tool_use` y `web_search_tool_result` con `encrypted_content`, que hay que **devolver intacto** en la siguiente petición. Las citas van siempre activadas y **hay que mostrarlas** al usuario final.
- `stop_reason: "pause_turn"`: hay que reenviar el mensaje del asistente tal cual para continuar. Si en el mismo grupo hay llamada a herramienta propia y búsqueda, devuelve `tool_use` y hace la búsqueda en la siguiente petición.
- La búsqueda está activada por defecto en la organización y se puede restringir por dominios en la consola.

## 2. OpenRouter

Precios leídos de `https://openrouter.ai/api/v1/models` (JSON público) el 2026-12-19. «Búsqueda» = campo `pricing.web_search` en USD por búsqueda nativa.

| Modelo (id OpenRouter) | Entrada | Salida | Lectura caché | Búsqueda nativa | Publicado |
|---|---|---|---|---|---|
| anthropic/claude-haiku-5.5 | 0,10 | 0,50 | 0,01 | 0,01 | 2026-10-07 |
| anthropic/claude-sonnet-5.5 | 2 | 10 | 0,10 | 0,01 | 2026-09-28 |
| openai/gpt-6-luna | 0,10 | 0,50 | 0,01 | 0,01 | 2026-09-22 |
| openai/gpt-6.1-terra | 1 | 5 | 0,05 | 0,01 | 2026-10-26 |
| openai/gpt-6.1-sol (en el catálogo) | 2 | 10 | 0,10 | 0,01 | 2026-09-29 |
| openai/gpt-6.2-sol (sucesor) | 2 | 10 | 0,10 | 0,01 | 2026-11-17 |
| x-ai/grok-4.7 | 2 | 6 | **0,50** | 0,005 | 2026-09-21 |
| deepseek/deepseek-v4.1-flash-1017 (en el catálogo) | 0,10 | 0,40 | 0,002 | no | 2026-10-17 |
| deepseek/deepseek-v4.1-flash-1214 | 0,15 (pico 0,30) | 0,60 (pico 1,20) | 0,003 | no | 2026-12-14 |
| deepseek/deepseek-v4-pro-0813 (GA de V4 Pro) | 0,66 (pico 1,32) | 1,98 (pico 3,96) | 0,022 | no | 2026-08-12 |
| google/gemini-3.8-flash | 0,825 | 4,125 | 0,0825 | 0,014 | 2026-09-02 |
| qwen/qwen3.8-flash | 0,15 | 0,47 | 0,016 | no | 2026-08-26 |

- DeepSeek tiene tarifa de pico de lunes a viernes de 01:00 a 04:00 y de 06:00 a 10:00 UTC (precio doble). El resto de horas y el fin de semana, tarifa valle. En España (UTC+1 en invierno) la franja cara es de 07:00 a 11:00; por la tarde y noche se paga la tarifa valle.
- El catálogo (`src/llm/models.ts`) anota DeepSeek V4.1 Flash 1017 a 0,15 / 0,60. Hoy OpenRouter lo lista a 0,10 / 0,40. No afecta al registro, porque CoachUsage guarda el coste real de OpenRouter, pero sí a lo que muestra el selector.

Fuente: https://openrouter.ai/docs/guides/features/server-tools/web-search (leída 2026-12-19).

- La herramienta de servidor `openrouter:web_search` está **en beta**. El plugin `web` y el sufijo `:online` están **obsoletos**.
- Motores: `auto` (el nativo si existe y, si no, Exa), `native`, `exa`, `parallel`, `perplexity` y `firecrawl`.
- Precio por petición: Exa 0,007 USD (instant, fast o auto; hasta 10 resultados); Parallel 0,001 (turbo, fast) o 0,005 (basic, advanced); Perplexity 0,005; Firecrawl 0,005 más 0,0125 por resultado; nativo, lo que cobre el proveedor.
- Límites: `max_uses`, `max_total_results`, `max_results` (1-25) y `max_tool_calls` (30 como máximo). Dominios: `allowed_domains` y `excluded_domains`, según el motor.
- Coste: va incluido en `usage.cost`, el mismo campo que ya guarda CoachUsage como coste real.
- Los ejemplos usan `/api/v1/responses`. La página general de herramientas de servidor menciona su uso en Chat Completions (`usage.server_tool_use_details`), pero **no está verificado** con una llamada real: hay que probarlo antes de depender de ello.
- Fuente: https://openrouter.ai/docs/guides/features/server-tools/overview (leída 2026-12-19): «Server tools work alongside your own user-defined tools». OpenRouter ejecuta las herramientas de servidor y el cliente solo recibe las suyas.

## 3. OpenAI (búsqueda nativa) y APIs de búsqueda propias

- OpenAI `web_search`: 10 USD por 1.000 llamadas más los tokens del contenido, según el fragmento de https://developers.openai.com/api/docs/pricing en los resultados de búsqueda. **No verificado** en la página en vivo. Coincide con el 0,01 que da OpenRouter.
- Brave Search API: ~5 USD por 1.000 peticiones, con unos 5 USD de crédito gratis al mes, según agregadores. **No verificado** en la página oficial (https://brave.com/search/api).
- Tavily: 1.000 créditos gratis al mes; pago por uso a 0,008 USD por crédito (búsqueda básica = 1 crédito, avanzada = 2), según su documentación indexada (https://docs.tavily.com/documentation/api-credits). **Verificar** en https://www.tavily.com/pricing.

## 4. Uso real en producción (consultas de solo lectura a D1, 2026-12-19)

- `CoachUsage`: **0 filas**. El registro de consumo (migraciones 0016/0017) está desplegado, pero todavía no ha entrado ninguna consulta. No hay línea base.
- `Users.LlmModel` del usuario 13: `deepseek-v4.1-flash`, que es el modelo que usa ahora.
- `LlmStats` (muestras pequeñas; ttft = desde que se pide al modelo hasta el primer texto):

| Modelo | Jobs | ttft medio | Muestras de velocidad |
|---|---|---|---|
| deepseek-v4.1-flash | 107 | 9,0 s | 108 |
| deepseek-v4.1-flash-high | 13 | 2,1 s | 5 |
| gpt-6.1-sol | 4 | 6,3 s | 3 |
| claude-haiku-5-5 (razonamiento adaptativo, esfuerzo medio) | 3 | **36 s** | 1 |

- Datos del usuario 13: 78 ejercicios activos, 166 entrenos (21 en los últimos 90 días, ~1,6 por semana), 2.473 series, el 99 % marcadas como hechas en los últimos 90 días, y 5 memorias activas. Entre ellas: objetivo Hyrox (el running no se registra en la app), rehabilitación de hombro, 2-3 sesiones por semana y mancuernas anotadas como suma de las dos.
