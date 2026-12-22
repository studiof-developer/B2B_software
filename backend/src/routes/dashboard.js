import { Router } from 'express';
import { pool } from '../db.js';
import { getStatus } from '../settings.js';

// Cifras del tablero de Inicio. Solo agregados: sin correos ni datos de personas. Lo ve cualquier usuario con sesión.
const router = Router();
const handle = (fn) => (req, res, next) => fn(req, res).catch(next);

router.get('/', handle(async (req, res) => {
  const [stages, contacts, seqs, lines, top, status] = await Promise.all([
    pool.query('SELECT stage, count(*)::int AS n FROM companies GROUP BY stage'),
    pool.query('SELECT count(*)::int AS total, count(*) FILTER (WHERE is_purchasing)::int AS purchasing FROM contacts'),
    pool.query('SELECT count(*)::int AS n FROM sequences'),
    pool.query("SELECT status, count(*)::int AS n FROM first_lines GROUP BY status"),
    pool.query("SELECT id, name, country, score, stage FROM companies WHERE stage <> 'descartado' ORDER BY score DESC, id LIMIT 5"),
    getStatus(),
  ]);
  const byStage = Object.fromEntries(stages.rows.map((r) => [r.stage, r.n]));
  const line = Object.fromEntries(lines.rows.map((r) => [r.status, r.n]));
  res.json({
    companies: { total: Object.values(byStage).reduce((a, b) => a + b, 0), byStage },
    contacts: contacts.rows[0],
    sequences: seqs.rows[0].n,
    firstLines: { approved: line.aprobada ?? 0, draft: line.borrador ?? 0 },
    top: top.rows,
    status,
  });
}));

export default router;
