import { Router } from 'express';
import { pool } from '../db.js';
import { bad } from '../userRules.js';
import { STAGES } from './companies.js';

// Se monta con requireAuth + admin/comercial. Tablero por etapa y ficha completa de una empresa.
const router = Router();
const handle = (fn) => (req, res, next) => fn(req, res).catch((err) => (err.status ? res.status(err.status).json({ error: err.message }) : next(err)));
const PER_STAGE = 30; // shortcut: 30 tarjetas por columna, cuando haya más usar filtros o paginar por columna

router.get('/', handle(async (req, res) => {
  const { rows } = await pool.query(`
    SELECT * FROM (
      SELECT co.id, co.name, co.country, co.score, co.stage,
             COALESCE((SELECT sum(q.quantity * q.unit_price) FROM quotes q WHERE q.company_id = co.id AND q.status IN ('borrador', 'enviada')), 0)::float8 AS "openQuote",
             (SELECT count(*)::int FROM activities a WHERE a.company_id = co.id AND a.kind = 'tarea' AND a.done_at IS NULL) AS "pendingTasks",
             (SELECT count(*)::int FROM activities a WHERE a.company_id = co.id AND a.kind = 'tarea' AND a.done_at IS NULL AND a.due_at < now()) AS "overdueTasks",
             (SELECT count(*)::int FROM replies r JOIN contacts c ON c.id = r.contact_id WHERE c.company_id = co.id AND r.status = 'nueva' AND r.kind = 'respuesta') AS "newReplies",
             row_number() OVER (PARTITION BY co.stage ORDER BY co.score DESC, co.id) AS rn
      FROM companies co WHERE co.stage <> 'descartado'
    ) t WHERE rn <= ${PER_STAGE} ORDER BY score DESC, id`);
  const { rows: counts } = await pool.query("SELECT stage, count(*)::int AS n FROM companies WHERE stage <> 'descartado' GROUP BY stage");
  const totals = Object.fromEntries(counts.map((c) => [c.stage, c.n]));
  res.json(STAGES.filter((s) => s !== 'descartado').map((stage) => ({ stage, total: totals[stage] ?? 0, cards: rows.filter((r) => r.stage === stage).map(({ rn, stage: _s, ...c }) => c) })));
}));

router.get('/:id', handle(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) throw bad('Identificador inválido');
  const { rows: [company] } = await pool.query(`SELECT id, name, country, domain, website, score, stage, discard_reason AS "discardReason", total_units::float8 AS "totalUnits", unit_value::float8 AS "unitValue", reasons FROM companies WHERE id = $1`, [id]);
  if (!company) return res.status(404).json({ error: 'No existe esa empresa' });
  const [contacts, replies] = await Promise.all([
    pool.query('SELECT id, name, title, email, language, is_purchasing AS "isPurchasing", email_status AS "emailStatus" FROM contacts WHERE company_id = $1 ORDER BY is_purchasing DESC, id', [id]),
    pool.query(`SELECT r.id, r.category, r.summary, r.status, r.received_at AS "receivedAt" FROM replies r JOIN contacts c ON c.id = r.contact_id WHERE c.company_id = $1 AND r.kind = 'respuesta' ORDER BY r.received_at DESC LIMIT 10`, [id]),
  ]);
  res.json({ company, contacts: contacts.rows, replies: replies.rows });
}));

export default router;
