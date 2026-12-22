// Motor de envío. Se ejecuta en un ciclo corto; cada vuelta envía como máximo un correo por buzón.
// Nada sale si: el envío está apagado o la configuración incompleta, fuera de la ventana, el buzón sin cupo/pausa,
// el contacto está en bajas, o a la plantilla le falta un dato (entonces la inscripción queda "bloqueada" con el motivo).
import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { pool } from './db.js';
import { getConfig, getStatus } from './settings.js';
import { buildValues, renderMessage } from './templates.js';
import { dailyLimit, dueAt, inWindow, pickMailbox } from './warmup.js';
import { decrypt, loadKey } from './mailCrypto.js';

export const SEND_TZ = process.env.SEND_TZ || 'America/Guatemala';
export const baseUrl = () => (process.env.PUBLIC_BASE_URL || 'http://localhost:5180').replace(/\/$/, '');
const DAY = 86400000;
const short = (msg) => String(msg ?? '').replace(/\s+/g, ' ').slice(0, 300);

export function smtpTransport(box, key = loadKey()) {
  return nodemailer.createTransport({
    host: box.smtpHost, port: box.smtpPort, secure: box.smtpSecure,
    auth: { user: box.smtpUser, pass: decrypt(box.smtpPassEnc, key) },
    connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000,
  });
}

const BOX_COLS = `id, email, display_name AS "displayName", smtp_host AS "smtpHost", smtp_port AS "smtpPort", smtp_secure AS "smtpSecure",
  smtp_user AS "smtpUser", smtp_pass_enc AS "smtpPassEnc", daily_limit AS "dailyLimit", warmup_started_at AS "warmupStartedAt", fail_count AS "failCount"`;

async function loadBoxes(db, config, now, tz) {
  const { rows: boxes } = await db.query(`SELECT ${BOX_COLS} FROM mailboxes WHERE active`);
  if (!boxes.length) return [];
  const { rows: usage } = await db.query(
    `SELECT mailbox_id AS id,
            count(*) FILTER (WHERE status = 'enviado' AND sent_at >= date_trunc('day', $2::timestamptz AT TIME ZONE $3) AT TIME ZONE $3)::int AS "sentToday",
            max(sent_at) AS "lastSentAt"
     FROM emails WHERE mailbox_id = ANY($1) AND sent_at >= $2::timestamptz - interval '2 days' GROUP BY mailbox_id`,
    [boxes.map((b) => b.id), now, tz]);
  const byId = new Map(usage.map((u) => [u.id, u]));
  return boxes.map((b) => ({ ...b, sentToday: byId.get(b.id)?.sentToday ?? 0, lastSentAt: byId.get(b.id)?.lastSentAt ?? null, limit: dailyLimit(b, config.warmup, now) }));
}

// Procesa un buzón: toma la inscripción vencida más antigua y la envía (o la bloquea/detiene con motivo).
async function sendOne(db, box, { now, config, transportFor, base }) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { rows: [e] } = await client.query(
      `SELECT e.id, e.contact_id AS "contactId", e.sequence_id AS "sequenceId", e.current_step AS "currentStep", e.started_at AS "startedAt",
              c.email, c.first_name AS "firstName", c.name, c.title, c.country, c.language, c.email_status AS "emailStatus", co.name AS "companyName", co.stage
       FROM enrollments e JOIN contacts c ON c.id = e.contact_id LEFT JOIN companies co ON co.id = c.company_id
       WHERE e.status = 'activa' AND e.next_send_at <= $1 AND (e.mailbox_id IS NULL OR e.mailbox_id = $2)
       ORDER BY e.next_send_at LIMIT 1 FOR UPDATE OF e SKIP LOCKED`, [now, box.id]);
    if (!e) { await client.query('COMMIT'); return null; }

    const stop = async (status, reason) => {
      await client.query('UPDATE enrollments SET status = $2, last_error = $3 WHERE id = $1', [e.id, status, reason]);
      await client.query('COMMIT');
      return { id: e.id, outcome: status };
    };
    const domain = e.email.split('@')[1];
    const { rowCount: suppressed } = await client.query('SELECT 1 FROM suppressions WHERE email = $1 OR domain = $2', [e.email, domain]);
    if (suppressed) return await stop('detenida', 'En la lista de bajas');
    if (e.emailStatus !== 'revisado') return await stop('detenida', `Estado del correo: ${e.emailStatus}`);
    if (e.stage === 'descartado') return await stop('detenida', 'La empresa fue descartada');

    const { rows: [step] } = await client.query(
      'SELECT step, subject, body FROM sequence_steps WHERE sequence_id = $1 AND language = $2 AND step > $3 ORDER BY step LIMIT 1', [e.sequenceId, e.language, e.currentStep]);
    if (!step) return await stop('completada', null);

    const { rows: [fl] } = await client.query("SELECT text FROM first_lines WHERE contact_id = $1 AND status = 'aprobada'", [e.contactId]);
    const token = crypto.randomBytes(24).toString('base64url');
    const unsubUrl = `${base}/api/unsubscribe/${token}`;
    const values = buildValues({ contact: e, company: e.companyName ? { name: e.companyName } : null, config, firstLine: fl?.text, senderName: box.displayName });
    const msg = renderMessage({ ...step, language: e.language }, values, unsubUrl);
    if (!msg.ready) return await stop('bloqueada', `Falta: ${msg.missing.map((m) => m.label).join(', ')}`);

    let result;
    try {
      const info = await transportFor(box).sendMail({
        from: { name: box.displayName, address: box.email }, to: e.email, subject: msg.subject, text: msg.body,
        headers: { 'List-Unsubscribe': `<${unsubUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
      });
      await client.query(
        `INSERT INTO emails (enrollment_id, contact_id, mailbox_id, step, subject, body, message_id, status, unsub_token, sent_at) VALUES ($1, $2, $3, $4, $5, $6, $7, 'enviado', $8, $9)`,
        [e.id, e.contactId, box.id, step.step, msg.subject, msg.body, info?.messageId ?? null, token, now]);
      const { rows: [next] } = await client.query('SELECT min(step)::int AS s FROM sequence_steps WHERE sequence_id = $1 AND language = $2 AND step > $3', [e.sequenceId, e.language, step.step]);
      if (next.s) {
        // al menos un día entre pasos aunque la inscripción sea vieja: nunca dos correos seguidos al mismo contacto
        const at = new Date(Math.max(dueAt(e.startedAt, next.s, config.sequence.daysBetweenSteps).getTime(), now.getTime() + DAY));
        await client.query("UPDATE enrollments SET mailbox_id = $2, current_step = $3, next_send_at = $4, last_error = NULL WHERE id = $1", [e.id, box.id, step.step, at]);
      } else {
        await client.query("UPDATE enrollments SET mailbox_id = $2, current_step = $3, status = 'completada', last_error = NULL WHERE id = $1", [e.id, box.id, step.step]);
      }
      await client.query("UPDATE companies SET stage = 'contactado' WHERE id = (SELECT company_id FROM contacts WHERE id = $1) AND stage IN ('nuevo', 'calificado')", [e.contactId]);
      await client.query('UPDATE mailboxes SET fail_count = 0, last_error = NULL WHERE id = $1', [box.id]);
      result = { id: e.id, outcome: 'enviado' };
    } catch (err) {
      const reason = short(err.message);
      await client.query(`INSERT INTO emails (enrollment_id, contact_id, mailbox_id, step, subject, body, status, error, sent_at) VALUES ($1, $2, $3, $4, $5, $6, 'fallido', $7, $8)`,
        [e.id, e.contactId, box.id, step.step, msg.subject, msg.body, reason, now]);
      await client.query("UPDATE enrollments SET next_send_at = $2, last_error = $3 WHERE id = $1", [e.id, new Date(now.getTime() + 3600000), reason]);
      // tres fallos seguidos apagan el buzón: algo está mal (clave, bloqueo del proveedor) y seguir insistiendo daña su reputación
      await client.query('UPDATE mailboxes SET fail_count = fail_count + 1, last_error = $2, active = (fail_count + 1 < 3) WHERE id = $1', [box.id, reason]);
      result = { id: e.id, outcome: 'fallido' };
    }
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally { client.release(); }
}

export async function runTick({ db = pool, now = new Date(), transportFor = smtpTransport, tz = SEND_TZ, base = baseUrl() } = {}) {
  const status = await getStatus(db);
  if (!status.sending) return { skipped: status.enabled ? 'configuración incompleta' : 'envío apagado', results: [] };
  const config = await getConfig(db);
  if (!inWindow(now, config.sending, tz)) return { skipped: 'fuera de la ventana horaria', results: [] };

  let boxes = await loadBoxes(db, config, now, tz);
  const results = [];
  for (let box = pickMailbox(boxes, now, config.sending.pacingSeconds); box; box = pickMailbox(boxes, now, config.sending.pacingSeconds)) {
    boxes = boxes.filter((b) => b.id !== box.id); // un correo por buzón y vuelta
    const r = await sendOne(db, box, { now, config, transportFor, base });
    if (r) results.push({ mailboxId: box.id, ...r });
  }
  return { results };
}

// shortcut: un solo proceso y una vuelta cada 15 s; con varios backends habría que coordinar (el SKIP LOCKED ya evita enviar doble, no el ritmo por buzón).
export function startSender(intervalMs = 15000) {
  let running = false;
  return setInterval(async () => {
    if (running) return;
    running = true;
    try { await runTick(); } catch (err) { console.error('ciclo de envío:', err.message); }
    running = false;
  }, intervalMs);
}
