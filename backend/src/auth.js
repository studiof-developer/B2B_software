import jwt from 'jsonwebtoken';
import { pool } from './db.js';

const COOKIE = 'b2b_session';
const MAX_AGE_MS = 8 * 60 * 60 * 1000;

// Se lee al usarse (no al cargar) para que las pruebas fijen JWT_SECRET después de importar.
function secret() {
  const s = process.env.JWT_SECRET;
  if (!s || s.length < 32) throw new Error('JWT_SECRET debe existir y tener al menos 32 caracteres');
  return s;
}

export const signSession = (user) => jwt.sign({ id: user.id }, secret(), { expiresIn: '8h' });

export function setSessionCookie(res, user) {
  res.cookie(COOKIE, signSession(user), {
    httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', maxAge: MAX_AGE_MS,
  });
}
export const clearSessionCookie = (res) => res.clearCookie(COOKIE);

// Rol y estado se leen de la base en cada petición: desactivar a alguien o cambiarle el rol vale al instante.
// shortcut: una consulta por petición; con mucho tráfico, cachear unos segundos.
export async function requireAuth(req, res, next) {
  try {
    const token = req.cookies?.[COOKIE];
    if (!token) return res.status(401).json({ error: 'No has iniciado sesión' });
    let payload;
    try { payload = jwt.verify(token, secret()); } catch { return res.status(401).json({ error: 'Sesión no válida' }); }
    const { rows: [user] } = await pool.query('SELECT id, username, full_name AS "fullName", role, active FROM users WHERE id = $1', [payload.id]);
    if (!user || !user.active) return res.status(401).json({ error: 'Usuario no disponible' });
    req.user = { id: user.id, username: user.username, fullName: user.fullName, role: user.role };
    next();
  } catch (err) { next(err); }
}

export const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user?.role) ? next() : res.status(403).json({ error: 'No tienes permiso para esto' });
