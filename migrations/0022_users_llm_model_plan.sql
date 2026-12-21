-- Modelo de IA para CREAR EL PLAN (por usuario). NULL = «Automático»: el comportamiento de siempre
-- (DeepSeek V4 Pro con esfuerzo alto si el modelo del chat es DeepSeek, y si no, el modelo del chat).
-- Solo aditiva. El Worker tolera que la columna aun no exista: lee NULL y rechaza guardar con un 503 claro.
--
-- Aplicar DESPUES de desplegar el Worker (NUNCA migrations apply: produccion no tiene tabla d1_migrations):
--   yarn wrangler d1 execute mypr-eu --remote --file=./migrations/0022_users_llm_model_plan.sql
ALTER TABLE Users ADD COLUMN LlmModelPlan TEXT;
