import { Router } from 'express';
import { pool } from '../db.js';
import { bad } from '../userRules.js';

// Se monta con requireAuth + admin/comercial. Notas, llamadas, reuniones y tareas con fecha.
const router = Router();
const handle = (fn) => (req, res, next) => fn(req, res).catch((err) => (err.status ? res.status(err.status).json({ error: err.message }) : next(err)));
const idOf = (v) => { const id = Number(v); if (!Number.isInteger(id) || id < 1) throw bad('Identificador inválido'); return id; };
const KINDS = ['nota', 'llamada', 'reunion', 'tarea'];
const OUTCOMES = ['contesto', 'no_contesto', 'buzon', 'numero_equivocado'];
const COLS = `a.id, a.company_id AS "companyId", a.contact_id AS "contactId", a.kind, a.text, a.outcome, a.due_at AS "dueAt", a.done_at AS "doneAt", a.created_at AS "createdAt", u.full_name AS "author"`;

router.get('/', handle(async (req, res) => {
  const where = []; const params = [];
  if (req.query.companyId) { params.push(idOf(req.query.companyId)); where.push(`a.company_id = $${params.length}`); }
  if (req.query.pending === '1') where.push("a.kind = 'tarea' AND a.done_at IS NULL");
  const { rows } = await pool.query(
    `SELECT ${COLS}, co.name AS "companyName" FROM activities a JOIN companies co ON co.id = a.company_id LEFT JOIN users u ON u.id = a.created_by
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY (a.done_at IS NULL AND a.kind = 'tarea') DESC, COALESCE(a.due_at, a.created_at) ${req.query.pending === '1' ? 'ASC' : 'DESC'} LIMIT 200`, params);
  res.json(rows);
}));

router.post('/', handle(async (req, res) => {
  const b = req.body ?? {};
  const companyId = idOf(b.companyId);
  if (!KINDS.includes(b.kind)) throw bad('Tipo no válido');
  const text = String(b.text ?? '').trim().slice(0, 2000);
  if (!text) throw bad('Escribe el texto');
  let dueAt = null;
  if (b.dueAt) { dueAt = new Date(b.dueAt); if (Number.isNaN(dueAt.getTime())) throw bad('Fecha no válida'); }
  if (b.kind === 'tarea' && !dueAt) throw bad('Una tarea necesita fecha');
  if (b.outcome !== undefined && b.outcome !== null && (b.kind !== 'llamada' || !OUTCOMES.includes(b.outcome))) throw bad('Resultado de llamada no válido');
  const contactId = b.contactId ? idOf(b.contactId) : null;
  const { rowCount } = await pool.query('SELECT 1 FROM companies WHERE id = $1', [companyId]);
  if (!rowCount) throw bad('No existe esa empresa');
  if (contactId && !(await pool.query('SELECT 1 FROM contacts WHERE id = $1 AND company_id = $2', [contactId, companyId])).rowCount) throw bad('Ese contacto no es de esta empresa');
  const { rows: [r] } = await pool.query('INSERT INTO activities (company_id, contact_id, kind, text, due_at, created_by, outcome) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id', [companyId, contactId, b.kind, text, dueAt, req.user.id, b.outcome ?? null]);
  const { rows: [row] } = await pool.query(`SELECT ${COLS} FROM activities a LEFT JOIN users u ON u.id = a.created_by WHERE a.id = $1`, [r.id]);
  res.status(201).json(row);
}));

router.patch('/:id', handle(async (req, res) => {
  const id = idOf(req.params.id);
  if (typeof req.body?.done !== 'boolean') throw bad('Indica done: true o false');
  const { rowCount } = await pool.query("UPDATE activities SET done_at = CASE WHEN $2 THEN now() ELSE NULL END WHERE id = $1 AND kind = 'tarea'", [id, req.body.done]);
  if (!rowCount) return res.status(404).json({ error: 'No existe esa tarea' });
  res.json({ ok: true });
}));

router.delete('/:id', handle(async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM activities WHERE id = $1', [idOf(req.params.id)]);
  if (!rowCount) return res.status(404).json({ error: 'No existe esa actividad' });
  res.json({ ok: true });
}));

export default router;
