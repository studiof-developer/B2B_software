import { Router } from 'express';
import { pool } from '../db.js';
import { requireRole } from '../auth.js';
import { audit } from '../audit.js';
import { bad } from '../userRules.js';
import { STAGES } from './companies.js';
import { getPipelineConfig } from '../settings.js';
import { saveSetting } from '../settings.js';
import { weighted, toCsv, validatePipelineConfig } from '../pipeline.js';
import { FUNNEL_STAGES } from '../metrics.js';

// Se monta con requireAuth + admin/comercial. Tablero, filtros, movimientos, asignación, línea de tiempo y exportación.
const router = Router();
const handle = (fn) => (req, res, next) => fn(req, res).catch((err) => (err.status ? res.status(err.status).json({ error: err.message }) : next(err)));
const idOf = (v) => { const id = Number(v); if (!Number.isInteger(id) || id < 1) throw bad('Identificador inválido'); return id; };
const notFound = () => Object.assign(new Error('No existe esa empresa'), { status: 404 });
const OPEN = FUNNEL_STAGES.filter((s) => s !== 'cliente'); // etapas "en juego" para el resumen

// Una sola consulta base para tablero, totales y exportación: así los tres siempre coinciden con los mismos filtros.
function baseQuery(req, staleDays) {
  const params = []; const where = ["co.stage <> 'descartado'"]; const add = (v) => { params.push(v); return `$${params.length}`; };
  const q = req.query;
  if (q.q) where.push(`co.name_norm LIKE '%' || ${add(String(q.q).toLowerCase().trim().slice(0, 100))} || '%'`);
  if (q.country) where.push(`co.country = ${add(String(q.country).toUpperCase().slice(0, 3))}`);
  if (q.tag) where.push(`${add(String(q.tag).trim().slice(0, 30))} = ANY(co.tags)`);
  if (q.owner === 'me') where.push(`co.owner_id = ${add(req.user.id)}`);
  else if (q.owner === 'unassigned') where.push('co.owner_id IS NULL');
  else if (q.owner) where.push(`co.owner_id = ${add(idOf(q.owner))}`);
  const outer = [];
  if (q.stale === '1') outer.push(`b."stage" <> 'cliente' AND b."lastActivityAt" < now() - (${add(staleDays)} * interval '1 day')`);
  if (q.overdue === '1') outer.push('b."overdueTasks" > 0');
  const sql = `
    WITH base AS (
      SELECT co.id, co.name, co.country, co.score, co.stage, co.tags, co.owner_id AS "ownerId", u.full_name AS "ownerName",
             co.estimated_value::float8 AS "estimatedValue", co.won_value::float8 AS "wonValue", co.stage_changed_at AS "stageChangedAt",
             qq."openQuote", a."pendingTasks", a."overdueTasks", a."nextDue", r."newReplies",
             GREATEST(co.stage_changed_at, a."lastAct", e."lastMail", r."lastReply") AS "lastActivityAt",
             CASE WHEN co.stage = 'cliente' THEN COALESCE(co.won_value, NULLIF(qq."openQuote", 0), co.estimated_value)::float8
                  ELSE (CASE WHEN qq."openQuote" > 0 THEN qq."openQuote" ELSE co.estimated_value END)::float8 END AS value
      FROM companies co
      LEFT JOIN users u ON u.id = co.owner_id
      LEFT JOIN LATERAL (SELECT COALESCE(sum(quantity * unit_price) FILTER (WHERE status IN ('borrador', 'enviada')), 0)::float8 AS "openQuote" FROM quotes WHERE company_id = co.id) qq ON true
      LEFT JOIN LATERAL (SELECT count(*) FILTER (WHERE kind = 'tarea' AND done_at IS NULL)::int AS "pendingTasks",
                                count(*) FILTER (WHERE kind = 'tarea' AND done_at IS NULL AND due_at < now())::int AS "overdueTasks",
                                min(due_at) FILTER (WHERE kind = 'tarea' AND done_at IS NULL) AS "nextDue", max(created_at) AS "lastAct" FROM activities WHERE company_id = co.id) a ON true
      LEFT JOIN LATERAL (SELECT max(e.sent_at) AS "lastMail" FROM emails e JOIN contacts c ON c.id = e.contact_id WHERE c.company_id = co.id AND e.status = 'enviado' AND e.sent_at <= now()) e ON true
      LEFT JOIN LATERAL (SELECT count(*) FILTER (WHERE r.status = 'nueva' AND r.kind = 'respuesta')::int AS "newReplies", max(r.received_at) AS "lastReply" FROM replies r JOIN contacts c ON c.id = r.contact_id WHERE c.company_id = co.id) r ON true
      WHERE ${where.join(' AND ')}
    ), f AS (SELECT * FROM base b ${outer.length ? `WHERE ${outer.join(' AND ')}` : ''})`;
  return { sql, params };
}

router.get('/', handle(async (req, res) => {
  const cfg = await getPipelineConfig();
  const perStage = Math.min(300, Math.max(10, Number(req.query.perStage) || 60));
  const { sql, params } = baseQuery(req, cfg.staleDays);
  const [{ rows: cards }, { rows: totals }] = await Promise.all([
    pool.query(`${sql} SELECT * FROM (SELECT f.*, row_number() OVER (PARTITION BY stage ORDER BY (f."overdueTasks" > 0) DESC, score DESC, id) AS rn FROM f) t WHERE rn <= ${perStage} ORDER BY "overdueTasks" > 0 DESC, score DESC, id`, params),
    pool.query(`${sql} SELECT stage, count(*)::int AS total, COALESCE(sum(value), 0)::float8 AS value FROM f GROUP BY stage`, params),
  ]);
  const now = Date.now(); const staleMs = cfg.staleDays * 86400000;
  const stages = FUNNEL_STAGES.map((stage) => {
    const t = totals.find((x) => x.stage === stage) ?? { total: 0, value: 0 };
    const p = cfg.probabilities[stage];
    return {
      stage, probability: p, total: t.total, value: t.value, weighted: weighted(t.value, p),
      cards: cards.filter((c) => c.stage === stage).map(({ rn, stage: _s, ...c }) => ({ ...c, stale: stage !== 'cliente' && now - new Date(c.lastActivityAt).getTime() > staleMs })),
    };
  });
  const open = stages.filter((s) => OPEN.includes(s.stage));
  res.json({
    staleDays: cfg.staleDays, lostReasons: cfg.lostReasons, stages,
    summary: { count: open.reduce((a, s) => a + s.total, 0), value: open.reduce((a, s) => a + s.value, 0), weighted: open.some((s) => s.weighted !== null) ? open.reduce((a, s) => a + (s.weighted ?? 0), 0) : null,
      won: stages.find((s) => s.stage === 'cliente').value },
  });
}));

router.get('/config', handle(async (req, res) => res.json(await getPipelineConfig())));
router.put('/config', requireRole('admin'), handle(async (req, res) => {
  const v = validatePipelineConfig(req.body);
  await saveSetting('pipeline_config', v, req.user.id);
  await audit(req.user, 'pipeline_config', { staleDays: v.staleDays });
  res.json(v);
}));

router.get('/assignees', handle(async (req, res) => {
  const { rows } = await pool.query("SELECT id, full_name AS \"fullName\" FROM users WHERE active AND role IN ('admin', 'comercial') ORDER BY full_name");
  res.json(rows);
}));

// CSV de lo que se ve con los mismos filtros. Neutraliza fórmulas; la exportación queda en auditoría.
router.get('/export.csv', handle(async (req, res) => {
  const cfg = await getPipelineConfig();
  const { sql, params } = baseQuery(req, cfg.staleDays);
  const { rows } = await pool.query(`${sql} SELECT * FROM f ORDER BY stage, score DESC, id LIMIT 5000`, params);
  const cols = [
    { label: 'Empresa', get: (r) => r.name }, { label: 'País', get: (r) => r.country }, { label: 'Etapa', get: (r) => r.stage }, { label: 'Puntaje', get: (r) => r.score },
    { label: 'Valor', get: (r) => r.value }, { label: 'Responsable', get: (r) => r.ownerName }, { label: 'Etiquetas', get: (r) => r.tags.join(' | ') },
    { label: 'Tareas pendientes', get: (r) => r.pendingTasks }, { label: 'Última actividad', get: (r) => new Date(r.lastActivityAt).toISOString() },
  ];
  await audit(req.user, 'pipeline_exportado', { filas: rows.length });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="pipeline.csv"');
  res.send(`\ufeff${toCsv(cols, rows)}`);
}));

router.post('/bulk-assign', handle(async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(idOf) : [];
  if (!ids.length || ids.length > 200) throw bad('Selecciona entre 1 y 200 empresas');
  const userId = req.body.userId === null ? null : idOf(req.body.userId);
  if (userId && !(await pool.query("SELECT 1 FROM users WHERE id = $1 AND active AND role IN ('admin', 'comercial')", [userId])).rowCount) throw bad('Ese usuario no puede ser responsable');
  const { rowCount } = await pool.query('UPDATE companies SET owner_id = $2 WHERE id = ANY($1)', [ids, userId]);
  await audit(req.user, 'pipeline_asignacion', { empresas: rowCount, userId });
  res.json({ updated: rowCount });
}));

// Datos propios de la oportunidad: responsable, valor estimado y etiquetas.
router.patch('/:id', handle(async (req, res) => {
  const id = idOf(req.params.id); const b = req.body ?? {}; const sets = []; const params = [id]; const add = (col, v) => { params.push(v); sets.push(`${col} = $${params.length}`); };
  if (b.ownerId !== undefined) {
    const o = b.ownerId === null ? null : idOf(b.ownerId);
    if (o && !(await pool.query("SELECT 1 FROM users WHERE id = $1 AND active AND role IN ('admin', 'comercial')", [o])).rowCount) throw bad('Ese usuario no puede ser responsable');
    add('owner_id', o);
  }
  if (b.estimatedValue !== undefined) { const n = Number(b.estimatedValue); if (!Number.isFinite(n) || n < 0 || n > 99_999_999_999) throw bad('Valor no válido'); add('estimated_value', n); }
  if (b.tags !== undefined) {
    const t = [...new Set((Array.isArray(b.tags) ? b.tags : []).map((x) => String(x).trim().toLowerCase()).filter(Boolean))];
    if (t.length > 15 || t.some((x) => x.length > 30)) throw bad('Máximo 15 etiquetas de hasta 30 letras');
    add('tags', t);
  }
  if (!sets.length) throw bad('Nada que cambiar');
  const { rowCount } = await pool.query(`UPDATE companies SET ${sets.join(', ')} WHERE id = $1`, params);
  if (!rowCount) throw notFound();
  await audit(req.user, 'pipeline_editado', { id, campos: Object.keys(b) });
  res.json({ ok: true });
}));

// Mover de etapa. Perder pide motivo; ganar acepta el valor final (si no, el que tenía la tarjeta).
router.post('/:id/move', handle(async (req, res) => {
  const id = idOf(req.params.id); const { stage } = req.body ?? {};
  if (!STAGES.includes(stage)) throw bad('Etapa no válida');
  const reason = String(req.body.lostReason ?? '').trim().slice(0, 200);
  if (stage === 'descartado' && !reason) throw bad('Indica el motivo de la pérdida');
  let won = null;
  if (stage === 'cliente' && req.body.wonValue !== undefined && req.body.wonValue !== null && req.body.wonValue !== '') { won = Number(req.body.wonValue); if (!Number.isFinite(won) || won < 0 || won > 99_999_999_999) throw bad('Valor de la venta no válido'); }
  const { rows: [before] } = await pool.query('SELECT stage FROM companies WHERE id = $1', [id]);
  if (!before) throw notFound();
  if (before.stage === stage) return res.json({ ok: true, unchanged: true });
  await pool.query('UPDATE companies SET stage = $2, discard_reason = $3, won_value = $4 WHERE id = $1', [id, stage, stage === 'descartado' ? reason : null, won]);
  await audit(req.user, 'empresa_etapa', { id, antes: before.stage, despues: stage, motivo: reason || undefined, valor: won ?? undefined });
  res.json({ ok: true });
}));

// Línea de tiempo: cambios de etapa, notas, llamadas, correos, respuestas y cotizaciones de una empresa.
router.get('/:id/timeline', handle(async (req, res) => {
  const id = idOf(req.params.id);
  const { rows } = await pool.query(`
    SELECT * FROM (
      SELECT 'etapa' AS type, a.created_at AS at, (a.detail->>'antes') || ' → ' || (a.detail->>'despues') || COALESCE(' · ' || (a.detail->>'motivo'), '') AS text, a.username AS by
        FROM audit_log a WHERE a.action = 'empresa_etapa' AND a.detail->>'id' = ($1::int)::text
      UNION ALL SELECT x.kind, x.created_at, x.text || COALESCE(' (' || x.outcome || ')', ''), u.full_name FROM activities x LEFT JOIN users u ON u.id = x.created_by WHERE x.company_id = $1
      UNION ALL SELECT 'correo', e.sent_at, 'Paso ' || e.step || ': ' || e.subject, c.name FROM emails e JOIN contacts c ON c.id = e.contact_id WHERE c.company_id = $1 AND e.status = 'enviado' AND e.sent_at <= now()
      UNION ALL SELECT 'respuesta', r.received_at, r.category || COALESCE(' · ' || r.summary, ''), c.name FROM replies r JOIN contacts c ON c.id = r.contact_id WHERE c.company_id = $1 AND r.kind <> 'auto'
      UNION ALL SELECT 'cotizacion', q.created_at, 'COT-' || lpad(q.id::text, 4, '0') || ' creada: ' || q.product || ' x' || q.quantity, NULL FROM quotes q WHERE q.company_id = $1
      UNION ALL SELECT 'cotizacion', q.updated_at, 'COT-' || lpad(q.id::text, 4, '0') || ' ' || q.status, NULL FROM quotes q WHERE q.company_id = $1 AND q.status <> 'borrador'
    ) t ORDER BY at DESC LIMIT 100`, [id]);
  res.json(rows);
}));

router.get('/:id', handle(async (req, res) => {
  const id = idOf(req.params.id);
  const { rows: [company] } = await pool.query(`SELECT co.id, co.name, co.country, co.domain, co.website, co.score, co.stage, co.discard_reason AS "discardReason", co.total_units::float8 AS "totalUnits", co.unit_value::float8 AS "unitValue", co.reasons,
      co.owner_id AS "ownerId", u.full_name AS "ownerName", co.estimated_value::float8 AS "estimatedValue", co.won_value::float8 AS "wonValue", co.tags, co.stage_changed_at AS "stageChangedAt"
    FROM companies co LEFT JOIN users u ON u.id = co.owner_id WHERE co.id = $1`, [id]);
  if (!company) return res.status(404).json({ error: 'No existe esa empresa' });
  const [contacts, replies] = await Promise.all([
    pool.query('SELECT id, name, title, email, language, is_purchasing AS "isPurchasing", email_status AS "emailStatus" FROM contacts WHERE company_id = $1 ORDER BY is_purchasing DESC, id', [id]),
    pool.query(`SELECT r.id, r.category, r.summary, r.status, r.received_at AS "receivedAt" FROM replies r JOIN contacts c ON c.id = r.contact_id WHERE c.company_id = $1 AND r.kind = 'respuesta' ORDER BY r.received_at DESC LIMIT 10`, [id]),
  ]);
  res.json({ company, contacts: contacts.rows, replies: replies.rows });
}));

export default router;
