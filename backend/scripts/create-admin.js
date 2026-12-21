// Crea el primer administrador. Pide los datos por consola (la contraseña no se muestra ni va por argumento).
// Uso: docker compose exec backend node scripts/create-admin.js
import readline from 'readline';
import bcrypt from 'bcryptjs';
import { pool } from '../src/db.js';
import { runMigrations } from '../src/migrate.js';
import { validateNewUser } from '../src/userRules.js';

let muted = false;
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY) });
const write = rl._writeToOutput?.bind(rl);
if (write) rl._writeToOutput = (s) => { if (!muted || s.includes('\n')) write(s); };
const lines = rl[Symbol.asyncIterator](); // en cola: también sirve si las respuestas llegan juntas por una tubería
const ask = async (q, hidden = false) => {
  process.stdout.write(q);
  muted = hidden;
  const { value } = await lines.next();
  muted = false;
  if (hidden && process.stdin.isTTY) process.stdout.write('\n');
  return String(value ?? '').trim();
};

try {
  const username = (await ask('Usuario: ')).toLowerCase();
  const fullName = await ask('Nombre completo: ');
  const password = await ask('Contraseña (mínimo 10 caracteres): ', true);
  const again = await ask('Repite la contraseña: ', true);
  if (password !== again) throw new Error('Las contraseñas no coinciden');
  const u = validateNewUser({ username, fullName, password, role: 'admin' });
  await runMigrations();
  await pool.query('INSERT INTO users (username, full_name, password_hash, role) VALUES ($1, $2, $3, $4)',
    [u.username, u.fullName, await bcrypt.hash(password, 12), 'admin']);
  await pool.query("INSERT INTO audit_log (username, action, detail) VALUES ($1, 'admin_creado_por_consola', $2)", [u.username, { username: u.username }]);
  console.log(`\nAdministrador "${u.username}" creado.`);
} catch (err) {
  console.error(`\nNo se creó: ${err.code === '23505' ? 'ese usuario ya existe' : err.message}`);
  process.exitCode = 1;
} finally {
  rl.close();
  await pool.end();
}
