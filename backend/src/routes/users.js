import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { pool } from '../db.js';
import { audit } from '../audit.js';
import { ROLES, bad, validateNewUser, validatePassword } from '../userRules.js';

const router = Router(); // se monta con requireAuth + requireRole('admin')
const handle = (fn) => (req, res, next) => fn(req, res).catch((err) => (err.status ? res.status(err.status).json({ error: err.message }) : next(err)));
const COLS = 'id, username, full_name AS "fullName", role, active, created_at AS "createdAt"'; // nunca password_hash

router.get('/', handle(async (req, res) => {
  res.json((await pool.query(`SELECT ${COLS} FROM users ORDER BY created_at`)).rows);
}));

router.post('/', handle(async (req, res) => {
  const u = validateNewUser(req.body ?? {});
  const hash = await bcrypt.hash(req.body.password, 12);
  try {
    const { rows: [row] } = await pool.query(
      `INSERT INTO users (username, full_name, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING ${COLS}`,
      [u.username, u.fullName, hash, u.role]);
    await audit(req.user, 'usuario_creado', { username: u.username, role: u.role });
    res.status(201).json(row);
  } catch (err) {
    if (err.code === '23505') throw bad('Ese usuario ya existe');
    throw err;
  }
}));

router.patch('/:id', handle(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) throw bad('Identificador inválido');
  const { fullName, role, active, password } = req.body ?? {};
  // Sin esto un admin podría quedarse sin acceso al desactivarse o bajarse el rol.
  if (id === req.user.id && (active === false || (role && role !== 'admin'))) throw bad('No puedes quitarte tu propio acceso de administrador');
  if (role !== undefined && !ROLES.includes(role)) throw bad('Rol no válido');
  if (password !== undefined) validatePassword(password);
  const hash = password !== undefined ? await bcrypt.hash(password, 12) : null;
  const { rows: [row] } = await pool.query(
    `UPDATE users SET full_name = COALESCE($2, full_name), role = COALESCE($3, role),
       active = COALESCE($4, active), password_hash = COALESCE($5, password_hash)
     WHERE id = $1 RETURNING ${COLS}`,
    [id, fullName?.trim() || null, role ?? null, typeof active === 'boolean' ? active : null, hash]);
  if (!row) throw Object.assign(new Error('No existe ese usuario'), { status: 404 });
  await audit(req.user, 'usuario_modificado', { id, role, active, fullName, passwordChanged: password !== undefined });
  res.json(row);
}));

export default router;
