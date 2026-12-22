import { pool } from './db.js';
import { withDefaults, missingFields } from './config.js';
import { withPipelineDefaults } from './pipeline.js';

// Lectura/escritura de app_settings. Un valor guardado se mezcla con los defaults, así una clave nueva en una fase futura no rompe lo ya guardado.
export async function getConfig(db = pool) {
  const { rows: [row] } = await db.query("SELECT value FROM app_settings WHERE key = 'b2b_config'");
  return withDefaults(row?.value);
}

// b2b_enabled apagado por defecto: sin fila, está apagado.
export async function isEnabled(db = pool) {
  const { rows: [row] } = await db.query("SELECT value FROM app_settings WHERE key = 'b2b_enabled'");
  return row?.value === true;
}

export async function saveSetting(key, value, userId, db = pool) {
  await db.query(
    `INSERT INTO app_settings (key, value, updated_by) VALUES ($1, $2::jsonb, $3)
     ON CONFLICT (key) DO UPDATE SET value = $2::jsonb, updated_by = $3, updated_at = now()`,
    [key, JSON.stringify(value), userId]);
}

// "enabled" es el interruptor; "sending" es lo que de verdad pueden mirar los trabajadores: encendido Y configuración completa.
export async function getStatus(db = pool) {
  const [enabled, config] = await Promise.all([isEnabled(db), getConfig(db)]);
  const missing = missingFields(config);
  return { enabled, ready: missing.length === 0, sending: enabled && missing.length === 0, missing };
}

// Ajustes del pipeline (días sin actividad, motivos de pérdida, probabilidades por etapa).
export async function getPipelineConfig(db = pool) {
  const { rows: [row] } = await db.query("SELECT value FROM app_settings WHERE key = 'pipeline_config'");
  return withPipelineDefaults(row?.value);
}
