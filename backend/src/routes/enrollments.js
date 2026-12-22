import { Router } from 'express';
import { pool } from '../db.js';
import { audit } from '../audit.js';
import { bad } from '../userRules.js';

// Se monta con requireAuth + admin/comercial. Inscribir no envía nada: el motor de envío decide cuándo (y solo si el envío está encendido).
const router = Router();
const handle = (fn) => (req, res, next) => fn(req, res).catch((err) => (err.status ? res.status(err.status).json({ error: err.message }) : next(err)));
const idOf = (v) => { const id = Number(v); if (!Number.isInteger(id) || id < 1) throw bad('Identificador inválido'); return id; };
const MAX_BATCH = 500;

router.post('/', handle(async (req, res) => {
  const sequenceId = idOf(req.body?.sequenceId);
  const ids = [...new Set(Array.isArray(req.body?.contactIds) ? req.body.contactIds.map(idOf) : [])];
  if (!ids.length || ids.length > MAX_BATCH) throw bad(`Elige de 1 a ${MAX_BATCH} contactos`);
  const { rowCount } = await pool.query('SELECT 1 FROM sequences WHERE id = $1', [sequenceId]);
  if (!rowCount) return res.status(404).json({ error: 'No existe esa secuencia' });

  const { rows: contacts } = await pool.query(`
    SELECT c.id, c.is_purchasing AS "isPurchasing", c.email_status AS "emailStatus", c.language, co.stage,
           EXISTS (SELECT 1 FROM sequence_steps s WHERE s.sequence_id = $2 AND s.language = c.language) AS "hasSteps",
           EXISTS (SELECT 1 FROM suppressions x WHERE x.email = c.email OR x.domain = split_part(c.email, '@', 2)) AS suppressed
    FROM contacts c LEFT JOIN companies co ON co.id = c.company_id WHERE c.id = ANY($1)`, [ids, sequenceId]);
  const found = new Map(contacts.map((c) => [c.id, c]));
  const skipped = []; const ok = [];
  for (const id of ids) {
    const c = found.get(id);
    const reason = !c ? 'No existe'
      : c.suppressed ? 'Está en la lista de bajas'
      : c.emailStatus !== 'revisado' ? 'Correo no válido para enviar'
      : !c.isPurchasing ? 'No es un cargo de compras'
      : c.stage === 'descartado' ? 'Empresa descartada'
      : !c.hasSteps ? `La secuencia no tiene pasos en ${c.language}` : null;
    if (reason) skipped.push({ contactId: id, reason }); else ok.push(id);
  }
  let enrolled = 0;
  if (ok.length) {
    const r = await pool.query(
      `INSERT INTO enrollments (contact_id, sequence_id, created_by) SELECT x, $2, $3 FROM unnest($1::int[]) AS x ON CONFLICT (contact_id, sequence_id) DO NOTHING`,
      [ok, sequenceId, req.user.id]);
    enrolled = r.rowCount;
    for (let i = 0; i < ok.length - enrolled; i += 1) skipped.push({ contactId: null, reason: 'Ya estaba inscrito' });
  }
  await audit(req.user, 'envios_inscritos', { sequenceId, inscritos: enrolled, omitidos: skipped.length });
  res.status(201).json({ enrolled, skipped });
}));

router.get('/emails', handle(async (req, res) => {
  const { rows } = await pool.query(`
    SELECT e.id, e.step, e.subject, e.status, e.error, e.sent_at AS "sentAt", c.name AS "contactName", co.name AS "companyName", m.email AS "mailbox"
    FROM emails e LEFT JOIN contacts c ON c.id = e.contact_id LEFT JOIN companies co ON co.id = c.company_id LEFT JOIN mailboxes m ON m.id = e.mailbox_id
    ORDER BY e.sent_at DESC LIMIT 50`);
  res.json(rows);
}));

router.get('/', handle(async (req, res) => {
  const params = []; const where = ['1=1'];
  if (['activa', 'pausada', 'completada', 'detenida', 'bloqueada'].includes(req.query.status)) { params.push(req.query.status); where.push(`e.status = $${params.length}`); }
  const { rows } = await pool.query(`
    SELECT e.id, e.status, e.current_step AS "currentStep", e.next_send_at AS "nextSendAt", e.last_error AS "lastError",
           c.name AS "contactName", c.language, co.name AS "companyName", s.name AS "sequenceName"
    FROM enrollments e JOIN contacts c ON c.id = e.contact_id JOIN sequences s ON s.id = e.sequence_id LEFT JOIN companies co ON co.id = c.company_id
    WHERE ${where.join(' AND ')} ORDER BY e.id DESC LIMIT 200`, params);
  res.json(rows);
}));

const ACTIONS = { pausar: ['pausada', ['activa', 'bloqueada']], reanudar: ['activa', ['pausada', 'bloqueada']], detener: ['detenida', ['activa', 'pausada', 'bloqueada']] };
router.patch('/:id', handle(async (req, res) => {
  const id = idOf(req.params.id);
  const a = ACTIONS[req.body?.action];
  if (!a) throw bad('Acción no válida');
  const { rowCount } = await pool.query('UPDATE enrollments SET status = $2, last_error = CASE WHEN $2 = \'activa\' THEN NULL ELSE last_error END WHERE id = $1 AND status = ANY($3)', [id, a[0], a[1]]);
  if (!rowCount) return res.status(409).json({ error: 'No se puede hacer eso con una inscripción en ese estado' });
  res.json({ ok: true });
}));

export default router;
