import { Router } from 'express';
import { pool } from '../db.js';
import { audit } from '../audit.js';
import { bad } from '../userRules.js';
import { CATEGORIES } from '../replies.js';
import { runInboxTick } from '../inbox.js';

// Se monta con requireAuth + admin/comercial.
const router = Router();
const handle = (fn) => (req, res, next) => fn(req, res).catch((err) => (err.status ? res.status(err.status).json({ error: err.message }) : next(err)));
const idOf = (v) => { const id = Number(v); if (!Number.isInteger(id) || id < 1) throw bad('Identificador inválido'); return id; };
export const inbox = { tick: runInboxTick }; // las pruebas lo reemplazan

router.get('/count', handle(async (req, res) => {
  const { rows: [r] } = await pool.query("SELECT count(*)::int AS n FROM replies WHERE status = 'nueva'");
  res.json({ new: r.n });
}));

router.get('/', handle(async (req, res) => {
  const where = ["r.kind <> 'auto'"]; const params = [];
  if (['nueva', 'revisada'].includes(req.query.status)) { params.push(req.query.status); where.push(`r.status = $${params.length}`); }
  if ([...CATEGORIES, 'rebote'].includes(req.query.category)) { params.push(req.query.category); where.push(`r.category = $${params.length}`); }
  const { rows } = await pool.query(`
    SELECT r.id, r.kind, r.category, r.category_source AS "categorySource", r.summary, r.subject, r.body, r.status, r.received_at AS "receivedAt",
           c.id AS "contactId", c.name AS "contactName", c.title, co.name AS "companyName", m.email AS "mailbox"
    FROM replies r LEFT JOIN contacts c ON c.id = r.contact_id LEFT JOIN companies co ON co.id = c.company_id LEFT JOIN mailboxes m ON m.id = r.mailbox_id
    WHERE ${where.join(' AND ')} ORDER BY r.received_at DESC LIMIT 200`, params);
  res.json(rows);
}));

// La persona corrige la categoría y/o la marca como revisada. Pasar a "baja" bloquea el correo igual que si el comprador lo hubiera dicho.
router.patch('/:id', handle(async (req, res) => {
  const id = idOf(req.params.id);
  const { category, status } = req.body ?? {};
  if (category !== undefined && !CATEGORIES.includes(category)) throw bad('Categoría no válida');
  if (status !== undefined && !['nueva', 'revisada'].includes(status)) throw bad('Estado no válido');
  if (category === undefined && status === undefined) throw bad('Nada que cambiar');
  const { rows: [r] } = await pool.query(
    `UPDATE replies SET category = COALESCE($2, category), category_source = CASE WHEN $2::text IS NULL THEN category_source ELSE 'persona' END, status = COALESCE($3, status)
     WHERE id = $1 AND kind = 'respuesta' RETURNING contact_id AS "contactId"`, [id, category ?? null, status ?? null]);
  if (!r) return res.status(404).json({ error: 'No existe esa respuesta' });
  if (category === 'baja' && r.contactId) {
    const { rows: [c] } = await pool.query("UPDATE contacts SET email_status = 'baja' WHERE id = $1 RETURNING email", [r.contactId]);
    if (c) await pool.query("INSERT INTO suppressions (email, reason) VALUES ($1, 'pidió la baja respondiendo el correo') ON CONFLICT DO NOTHING", [c.email]);
    await pool.query("UPDATE enrollments SET status = 'detenida', last_error = 'Pidió la baja' WHERE contact_id = $1 AND status IN ('activa', 'pausada', 'bloqueada')", [r.contactId]);
    await audit(req.user, 'respuesta_marcada_baja', { replyId: id });
  }
  res.json({ ok: true });
}));

// "Revisar ahora": una vuelta de lectura sin esperar al sondeo.
router.post('/check', handle(async (req, res) => {
  const r = await inbox.tick();
  res.json(r);
}));

export default router;
