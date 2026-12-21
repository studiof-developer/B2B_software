import { readdirSync, readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { pool } from './db.js';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

// Aplica migrations/*.sql en orden, una transacción por archivo, y las registra. Idempotente: no repite lo ya aplicado.
export async function runMigrations(db = pool) {
  await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    filename TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  const applied = new Set((await db.query('SELECT filename FROM schema_migrations')).rows.map((r) => r.filename));
  for (const file of readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort()) {
    if (applied.has(file)) continue;
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query(readFileSync(join(DIR, file), 'utf8'));
      await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
      await client.query('COMMIT');
      console.log(`migración aplicada: ${file}`);
    } catch (err) {
      await client.query('ROLLBACK');
      // Fatal a propósito: arrancar con un esquema a medias es peor que fallar a la vista.
      throw new Error(`la migración ${file} falló: ${err.message}`);
    } finally {
      client.release();
    }
  }
}
