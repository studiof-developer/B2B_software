import { runMigrations } from './migrate.js';
import { createApp } from './app.js';
import { startSender } from './sender.js';
import { startInbox } from './inbox.js';
import { checkEnv } from './env.js';
import { pool } from './db.js';

// Falla al arrancar, no al primer login ni al primer envío, si el entorno es inseguro o incompleto.
const { errors, warnings } = checkEnv(process.env);
warnings.forEach((w) => console.warn(`aviso: ${w}`));
if (errors.length) { errors.forEach((e) => console.error(`error de entorno: ${e}`)); process.exit(1); }

process.on('unhandledRejection', (err) => console.error('promesa sin manejar:', err?.message ?? err));

await runMigrations();
// Cada vuelta de envío/lectura no hace nada si b2b_enabled está apagado o falta configuración.
const timers = [startSender(), startInbox()];

const port = Number(process.env.PORT) || 4000;
const server = createApp().listen(port, () => console.log(`API escuchando en :${port}`));

// Cierre ordenado (docker stop / despliegue): deja de aceptar, detiene los ciclos y cierra la base. Un envío en curso termina su transacción.
let closing = false;
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`${signal}: cerrando`);
  timers.forEach(clearInterval);
  server.close();
  setTimeout(() => process.exit(1), 15000).unref(); // si algo no cierra, no se queda colgado
  await pool.end().catch(() => {});
  process.exit(0);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
