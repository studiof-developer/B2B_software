// Lectura de respuestas por IMAP. Solo se guardan mensajes de personas que ya están en la base; el resto del buzón no se toca.
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { pool } from './db.js';
import { audit } from './audit.js';
import { getStatus } from './settings.js';
import { decrypt, loadKey } from './mailCrypto.js';
import { bounceInfo, isAutoReply, referencedIds, ruleCategory, stripQuoted } from './replies.js';
import { classifyReply, getClient, getModel } from './ai.js';

const MAX_PER_RUN = 100;
const MAX_SOURCE = 2 * 1024 * 1024;

const imapConfig = (box, key) => ({
  host: box.imapHost, port: box.imapPort, secure: box.imapSecure, logger: false,
  auth: { user: box.imapUser || box.smtpUser, pass: decrypt(box.smtpPassEnc, key) }, // misma contraseña que el SMTP
});

// Trae mensajes nuevos de INBOX. Primera lectura: solo los últimos 7 días (no se descarga un buzón de años).
export async function imapFetch(box, key = loadKey()) {
  const c = new ImapFlow(imapConfig(box, key));
  await c.connect();
  const lock = await c.getMailboxLock('INBOX');
  try {
    const uidValidity = Number(c.mailbox.uidValidity);
    const sameBox = box.imapUidValidity !== null && Number(box.imapUidValidity) === uidValidity;
    let uids = sameBox ? (await c.search({ uid: `${Number(box.imapLastUid) + 1}:*` }, { uid: true })) : (await c.search({ since: new Date(Date.now() - 7 * 86400000) }, { uid: true }));
    uids = (uids || []).filter((u) => !sameBox || u > Number(box.imapLastUid)).sort((a, b) => a - b).slice(0, MAX_PER_RUN);
    const messages = []; let lastUid = sameBox ? Number(box.imapLastUid) : 0;
    if (uids.length) {
      for await (const m of c.fetch(uids.join(','), { uid: true, source: true, size: true }, { uid: true })) {
        lastUid = Math.max(lastUid, m.uid);
        if (m.size > MAX_SOURCE) continue; // adjuntos enormes: se saltan, no se descargan
        const p = await simpleParser(m.source);
        messages.push({
          messageId: p.messageId, inReplyTo: p.inReplyTo, references: p.references, from: p.from?.value?.[0]?.address?.toLowerCase() ?? '',
          subject: p.subject ?? '', text: p.text ?? '', date: p.date ?? new Date(),
          headers: Object.fromEntries(['auto-submitted', 'x-autoreply', 'x-autorespond', 'precedence'].map((h) => [h, p.headers.get(h)]).filter(([, v]) => v)),
          contentType: p.headers.get('content-type')?.value ?? '',
        });
      }
    }
    if (!uids.length && !sameBox) lastUid = 0;
    return { messages, lastUid, uidValidity };
  } finally { lock.release(); await c.logout().catch(() => {}); }
}

export async function imapVerify(box, key = loadKey()) {
  const c = new ImapFlow(imapConfig(box, key));
  await c.connect();
  await c.logout();
}

// Procesa mensajes ya leídos: rebotes, respuestas automáticas y respuestas humanas.
export async function processMessages(db, box, messages, { aiClient = getClient() } = {}) {
  const out = { replies: 0, auto: 0, bounces: 0, ignored: 0 };
  for (const m of messages) {
    if (!m.messageId) { out.ignored += 1; continue; }
    const { rowCount: seen } = await db.query('SELECT 1 FROM replies WHERE message_id = $1', [m.messageId]);
    if (seen) continue;

    const bounce = bounceInfo({ from: m.from, subject: m.subject, text: m.text, contentType: m.contentType });
    const ids = referencedIds(m);
    const { rows: [sentMail] } = ids.length
      ? await db.query('SELECT enrollment_id AS "enrollmentId", contact_id AS "contactId" FROM emails WHERE message_id = ANY($1) AND mailbox_id = $2 LIMIT 1', [ids, box.id])
      : { rows: [] };
    const lookupEmail = bounce ? bounce.recipient : m.from;
    const { rows: [byAddr] } = lookupEmail ? await db.query('SELECT id FROM contacts WHERE email = $1', [lookupEmail]) : { rows: [] };
    const contactId = sentMail?.contactId ?? byAddr?.id ?? null;
    if (!contactId) { out.ignored += 1; continue; } // no es de nadie nuestro: ni se guarda

    const save = (kind, category, source, summary, body) => db.query(
      `INSERT INTO replies (mailbox_id, contact_id, enrollment_id, message_id, kind, category, category_source, summary, subject, body, status, received_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) ON CONFLICT (message_id) DO NOTHING`,
      [box.id, contactId, sentMail?.enrollmentId ?? null, m.messageId, kind, category, source, summary, String(m.subject).slice(0, 300), body, kind === 'respuesta' ? 'nueva' : 'revisada', m.date]);
    const stopSequences = (why) => db.query("UPDATE enrollments SET status = 'detenida', last_error = $2 WHERE contact_id = $1 AND status IN ('activa', 'pausada', 'bloqueada')", [contactId, why]);

    if (bounce) {
      await save('rebote', 'rebote', 'regla', bounce.hard ? 'Rebote definitivo' : 'Rebote temporal', null);
      if (bounce.hard) {
        await db.query("UPDATE contacts SET email_status = 'rebotado' WHERE id = $1 AND email_status = 'revisado'", [contactId]);
        await stopSequences('El correo rebotó');
      }
      out.bounces += 1; continue;
    }
    if (isAutoReply(m)) { await save('auto', 'auto', 'regla', null, null); out.auto += 1; continue; } // no frena la secuencia: nadie leyó el correo

    const body = stripQuoted(m.text).slice(0, 5000);
    let category = ruleCategory(`${m.subject}\n${body}`); let source = 'regla'; let summary = null;
    if (!category && aiClient && body) {
      try { const r = await classifyReply({ client: aiClient, text: body, model: getModel() }); if (r) { category = r.category; summary = r.summary; source = 'ia'; } }
      catch (e) { console.error('clasificar respuesta:', e.status ?? '', e.message); }
    }
    category ??= 'otro';
    await save('respuesta', category, source, summary, body);
    await stopSequences('Respondió');
    await db.query("UPDATE companies SET stage = 'respondio' WHERE id = (SELECT company_id FROM contacts WHERE id = $1) AND stage IN ('nuevo', 'calificado', 'contactado')", [contactId]);
    if (category === 'baja') {
      const { rows: [c] } = await db.query("UPDATE contacts SET email_status = 'baja' WHERE id = $1 RETURNING email", [contactId]);
      if (c) await db.query("INSERT INTO suppressions (email, reason) VALUES ($1, 'pidió la baja respondiendo el correo') ON CONFLICT DO NOTHING", [c.email]);
    }
    out.replies += 1;
  }
  return out;
}

const BOX_COLS = `id, smtp_user AS "smtpUser", smtp_pass_enc AS "smtpPassEnc", imap_host AS "imapHost", imap_port AS "imapPort", imap_secure AS "imapSecure",
  imap_user AS "imapUser", imap_last_uid AS "imapLastUid", imap_uidvalidity AS "imapUidValidity"`;

// Una vuelta de lectura: cada buzón activo con IMAP configurado. Solo corre con el interruptor general encendido.
export async function runInboxTick({ db = pool, fetcher = imapFetch, aiClient } = {}) {
  const status = await getStatus(db);
  if (!status.enabled) return { skipped: 'envío y lectura apagados', boxes: [] };
  const { rows: boxes } = await db.query(`SELECT ${BOX_COLS} FROM mailboxes WHERE active AND imap_host IS NOT NULL`);
  const boxesOut = [];
  for (const box of boxes) {
    try {
      const r = await fetcher(box);
      const out = await processMessages(db, box, r.messages, { aiClient });
      await db.query('UPDATE mailboxes SET imap_last_uid = $2, imap_uidvalidity = $3, imap_read_at = now(), imap_error = NULL WHERE id = $1', [box.id, r.lastUid, r.uidValidity]);
      if (out.replies || out.bounces) await audit(null, 'respuestas_leidas', { mailboxId: box.id, ...out });
      boxesOut.push({ mailboxId: box.id, ...out });
    } catch (err) {
      const reason = String(err.message ?? err).replace(/\s+/g, ' ').slice(0, 300);
      await db.query('UPDATE mailboxes SET imap_error = $2 WHERE id = $1', [box.id, reason]);
      boxesOut.push({ mailboxId: box.id, error: reason });
    }
  }
  return { boxes: boxesOut };
}

// shortcut: sondeo cada 60 s (no IMAP IDLE); suficiente para correo B2B, cambiar a IDLE si hace falta inmediatez.
export function startInbox(intervalMs = 60000) {
  let running = false;
  return setInterval(async () => {
    if (running) return;
    running = true;
    try { await runInboxTick(); } catch (err) { console.error('lectura de respuestas:', err.message); }
    running = false;
  }, intervalMs);
}
