import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { pool } from '../db.js';
import { requireAuth, setSessionCookie, clearSessionCookie } from '../auth.js';
import { createLimiter } from '../rateLimit.js';
import { audit } from '../audit.js';

const router = Router();
const handle = (fn) => (req, res, next) => fn(req, res).catch((err) => (err.status ? res.status(err.status).json({ error: err.message }) : next(err)));

// Dos límites: por IP (barrido de usuarios) y por usuario (fuerza bruta a una cuenta, aunque cambie de IP).
const WINDOW = 15 * 60 * 1000;
export const byIp = createLimiter({ max: 20, windowMs: WINDOW });
export const byUser = createLimiter({ max: 5, windowMs: WINDOW });

// Se compara contra un hash falso cuando el usuario no existe, para que el tiempo no delate qué usuarios hay.
const DUMMY_HASH = bcrypt.hashSync('no-es-una-contraseña', 12);

router.post('/login', handle(async (req, res) => {
  const username = String(req.body?.username ?? '').trim().toLowerCase();
  const password = String(req.body?.password ?? '');
  if (!username || !password) return res.status(400).json({ error: 'Escribe usuario y contraseña' });
  if (byIp.blocked(req.ip) || byUser.blocked(username)) return res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos.' });

  const { rows: [user] } = await pool.query('SELECT * FROM users WHERE username = $1', [username]);
  const ok = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !ok || !user.active) {
    byIp.fail(req.ip); byUser.fail(username);
    await audit(null, 'login_fallido', { username });
    return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
  }
  byUser.reset(username);
  setSessionCookie(res, user);
  await audit({ id: user.id, username }, 'login');
  res.json({ id: user.id, username, fullName: user.full_name, role: user.role });
}));

router.post('/logout', (req, res) => { clearSessionCookie(res); res.json({ ok: true }); });

router.get('/me', requireAuth, (req, res) => res.json(req.user));

export default router;
