import { Router } from 'express';
import { pool } from '../db.js';
import { SEND_TZ } from '../sender.js';
import { FUNNEL_STAGES, fillDays, funnel, pct, periodDays } from '../metrics.js';

// Se monta con requireAuth + admin/comercial. Solo agregados: nunca devuelve correos ni textos de personas.
const router = Router();
const handle = (fn) => (req, res, next) => fn(req, res).catch((err) => (err.status ? res.status(err.status).json({ error: err.message }) : next(err)));

router.get('/', handle(async (req, res) => {
  const days = periodDays(req.query.days);
  const since = new Date(Date.now() - days * 86400000);
  const q = (sql, params = []) => pool.query(sql, params).then((r) => r.rows);
  const [stages, perDay, mail, replyCats, bySeq, byBox, quotes, [{ today }]] = await Promise.all([
    q('SELECT stage, count(*)::int AS n FROM companies GROUP BY stage'),
    q(`SELECT to_char((sent_at AT TIME ZONE $2)::date, 'YYYY-MM-DD') AS day, count(*)::int AS n FROM emails WHERE status = 'enviado' AND sent_at >= $1 AND sent_at <= now() GROUP BY 1`, [since, SEND_TZ]),
    q(`SELECT count(*) FILTER (WHERE status = 'enviado')::int AS sent, count(*) FILTER (WHERE status = 'fallido')::int AS failed,
              count(DISTINCT contact_id) FILTER (WHERE status = 'enviado')::int AS contacts FROM emails WHERE sent_at >= $1 AND sent_at <= now()`, [since]),
    q(`SELECT category, count(*)::int AS n FROM replies WHERE received_at >= $1 AND kind <> 'auto' GROUP BY category`, [since]),
    q(`SELECT s.id, s.name,
              (SELECT count(*)::int FROM emails e JOIN enrollments en ON en.id = e.enrollment_id WHERE en.sequence_id = s.id AND e.status = 'enviado' AND e.sent_at >= $1) AS sent,
              (SELECT count(DISTINCT r.contact_id)::int FROM replies r JOIN enrollments en ON en.id = r.enrollment_id WHERE en.sequence_id = s.id AND r.kind = 'respuesta' AND r.received_at >= $1) AS replied,
              (SELECT count(DISTINCT r.contact_id)::int FROM replies r JOIN enrollments en ON en.id = r.enrollment_id WHERE en.sequence_id = s.id AND r.category IN ('interesado', 'pregunta') AND r.received_at >= $1) AS positive
       FROM sequences s ORDER BY sent DESC, s.id LIMIT 20`, [since]),
    q(`SELECT m.id, m.email, count(*) FILTER (WHERE e.status = 'enviado')::int AS sent, count(*) FILTER (WHERE e.status = 'fallido')::int AS failed
       FROM mailboxes m LEFT JOIN emails e ON e.mailbox_id = m.id AND e.sent_at >= $1 GROUP BY m.id ORDER BY sent DESC, m.id`, [since]),
    q(`SELECT status, count(*)::int AS n, COALESCE(sum(quantity * unit_price), 0)::float8 AS total FROM quotes WHERE created_at >= $1 GROUP BY status`, [since]),
    q('SELECT to_char((now() AT TIME ZONE $1)::date, \'YYYY-MM-DD\') AS today', [SEND_TZ]),
  ]);

  const cat = Object.fromEntries(replyCats.map((r) => [r.category, r.n]));
  const human = ['interesado', 'pregunta', 'no_interesado', 'baja', 'derivado', 'otro'].reduce((a, k) => a + (cat[k] ?? 0), 0);
  const { sent, failed, contacts } = mail[0];
  const stageCounts = Object.fromEntries(stages.map((s) => [s.stage, s.n]));
  const qm = Object.fromEntries(quotes.map((x) => [x.status, x]));
  res.json({
    days,
    funnel: funnel(stageCounts),
    discarded: stageCounts.descartado ?? 0,
    emails: { sent, failed, contacts, perDay: fillDays(perDay, days, today) },
    replies: { total: human, byCategory: cat, bounces: cat.rebote ?? 0,
      replyRate: pct(human, contacts), positiveRate: pct((cat.interesado ?? 0) + (cat.pregunta ?? 0), contacts), unsubRate: pct(cat.baja ?? 0, contacts), bounceRate: pct(cat.rebote ?? 0, sent) },
    sequences: bySeq.map((s) => ({ ...s, replyRate: pct(s.replied, s.sent), positiveRate: pct(s.positive, s.sent) })),
    mailboxes: byBox,
    quotes: { byStatus: qm, accepted: qm.aceptada?.total ?? 0, winRate: pct(qm.aceptada?.n ?? 0, (qm.aceptada?.n ?? 0) + (qm.rechazada?.n ?? 0)) },
    stagesOrder: FUNNEL_STAGES,
  });
}));

export default router;
