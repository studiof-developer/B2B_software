import { pool } from './db.js';

// Registra una acción sensible. Un fallo aquí se anota pero nunca rompe la acción real.
export async function audit(user, action, detail = null, db = pool) {
  try {
    await db.query('INSERT INTO audit_log (user_id, username, action, detail) VALUES ($1, $2, $3, $4)',
      [user?.id ?? null, user?.username ?? null, action, detail]);
  } catch (err) {
    console.error('no se pudo escribir en audit_log', err.message);
  }
}
