import { Router } from 'express';
import { pool } from '../db.js';
import { audit } from '../audit.js';
import { getConfig } from '../settings.js';
import { bad } from '../userRules.js';
import { encrypt, loadKey } from '../mailCrypto.js';
import { dailyLimit } from '../warmup.js';
import { SEND_TZ, smtpTransport } from '../sender.js';
import { imapVerify } from '../inbox.js';

// Se monta con requireAuth + admin. Las contraseñas entran cifradas y no vuelven a salir nunca.
const router = Router();
const handle = (fn) => (req, res, next) => fn(req, res).catch((err) => (err.status ? res.status(err.status).json({ error: err.message }) : next(err)));
const idOf = (v) => { const id = Number(v); if (!Number.isInteger(id) || id < 1) throw bad('Identificador inválido'); return id; };
export const transport = { for: smtpTransport, imap: imapVerify }; // las pruebas lo reemplazan

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function clean(b, { partial = false } = {}) {
  const out = {};
  const has = (k) => b?.[k] !== undefined;
  if (!partial || has('email')) { out.email = String(b?.email ?? '').trim().toLowerCase(); if (!EMAIL_RE.test(out.email)) throw bad('Correo del buzón no válido'); }
  if (!partial || has('displayName')) { out.displayName = String(b?.displayName ?? '').trim().slice(0, 100); if (!out.displayName) throw bad('Escribe el nombre que verá el comprador'); }
  if (!partial || has('smtpHost')) { out.smtpHost = String(b?.smtpHost ?? '').trim().toLowerCase(); if (!/^[a-z0-9.-]+$/.test(out.smtpHost) || !out.smtpHost.includes('.')) throw bad('Servidor SMTP no válido'); }
  if (!partial || has('smtpPort')) { out.smtpPort = Number(b?.smtpPort); if (!Number.isInteger(out.smtpPort) || out.smtpPort < 1 || out.smtpPort > 65535) throw bad('Puerto no válido'); }
  if (!partial || has('smtpSecure')) out.smtpSecure = b?.smtpSecure !== false;
  if (!partial || has('smtpUser')) { out.smtpUser = String(b?.smtpUser ?? '').trim(); if (!out.smtpUser) throw bad('Escribe el usuario SMTP'); }
  if (has('dailyLimit')) { const n = b.dailyLimit === null || b.dailyLimit === '' ? null : Number(b.dailyLimit); if (n !== null && (!Number.isInteger(n) || n < 1 || n > 2000)) throw bad('Tope diario: entero entre 1 y 2000'); out.dailyLimit = n; }
  if (has('imapHost')) { const h = String(b.imapHost ?? '').trim().toLowerCase(); if (h && (!/^[a-z0-9.-]+$/.test(h) || !h.includes('.'))) throw bad('Servidor IMAP no válido'); out.imapHost = h || null; }
  if (has('imapPort')) { const n = Number(b.imapPort); if (!Number.isInteger(n) || n < 1 || n > 65535) throw bad('Puerto IMAP no válido'); out.imapPort = n; }
  if (has('imapSecure')) out.imapSecure = b.imapSecure !== false;
  if (has('imapUser')) out.imapUser = String(b.imapUser ?? '').trim() || null;
  if (!partial && !b?.password) throw bad('Escribe la contraseña del buzón');
  if (has('password') && b.password && String(b.password).length > 500) throw bad('Contraseña demasiado larga');
  return out;
}
const needKey = () => { const key = loadKey(); if (!key) throw Object.assign(new Error('Falta MAIL_ENC_KEY en el servidor (32 bytes en base64 o hex): sin ella no se guardan contraseñas'), { status: 503 }); return key; };

router.get('/', handle(async (req, res) => {
  const config = await getConfig();
  const { rows } = await pool.query(`
    SELECT m.id, m.email, m.display_name AS "displayName", m.smtp_host AS "smtpHost", m.smtp_port AS "smtpPort", m.smtp_secure AS "smtpSecure", m.smtp_user AS "smtpUser",
           m.daily_limit AS "dailyLimit", m.active, m.warmup_started_at AS "warmupStartedAt", m.fail_count AS "failCount", m.last_error AS "lastError", m.imap_host AS "imapHost", m.imap_port AS "imapPort", m.imap_user AS "imapUser", m.imap_read_at AS "imapReadAt", m.imap_error AS "imapError",
           (SELECT count(*)::int FROM emails e WHERE e.mailbox_id = m.id AND e.status = 'enviado'
              AND e.sent_at >= date_trunc('day', now() AT TIME ZONE $1) AT TIME ZONE $1) AS "sentToday",
           (SELECT count(*)::int FROM emails e WHERE e.mailbox_id = m.id AND e.status = 'enviado') AS "sentTotal"
    FROM mailboxes m ORDER BY m.id`, [SEND_TZ]);
  const now = new Date();
  res.json(rows.map((m) => ({ ...m, limitToday: dailyLimit(m, config.warmup, now), warmupDay: Math.max(0, Math.floor((now - new Date(m.warmupStartedAt)) / 86400000)) + 1 })));
}));

router.post('/', handle(async (req, res) => {
  const key = needKey();
  const b = clean(req.body);
  try {
    const { rows: [m] } = await pool.query(
      `INSERT INTO mailboxes (email, display_name, smtp_host, smtp_port, smtp_secure, smtp_user, smtp_pass_enc, daily_limit, created_by, imap_host, imap_port, imap_secure, imap_user)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
      [b.email, b.displayName, b.smtpHost, b.smtpPort, b.smtpSecure, b.smtpUser, encrypt(req.body.password, key), b.dailyLimit ?? null, req.user.id, b.imapHost ?? null, b.imapPort ?? 993, b.imapSecure ?? true, b.imapUser ?? null]);
    await audit(req.user, 'buzon_creado', { id: m.id, email: b.email });
    res.status(201).json({ id: m.id });
  } catch (e) { if (e.code === '23505') throw bad('Ese buzón ya existe'); throw e; }
}));

router.patch('/:id', handle(async (req, res) => {
  const id = idOf(req.params.id);
  const b = clean(req.body, { partial: true });
  const sets = []; const params = [id];
  const map = { email: 'email', displayName: 'display_name', smtpHost: 'smtp_host', smtpPort: 'smtp_port', smtpSecure: 'smtp_secure', smtpUser: 'smtp_user', dailyLimit: 'daily_limit', imapHost: 'imap_host', imapPort: 'imap_port', imapSecure: 'imap_secure', imapUser: 'imap_user' };
  for (const [k, col] of Object.entries(map)) if (k in b) { params.push(b[k]); sets.push(`${col} = $${params.length}`); }
  if (req.body.password) { params.push(encrypt(req.body.password, needKey())); sets.push(`smtp_pass_enc = $${params.length}`); sets.push('fail_count = 0', 'last_error = NULL'); }
  if (typeof req.body.active === 'boolean') {
    params.push(req.body.active); sets.push(`active = $${params.length}`);
    if (req.body.active) sets.push('fail_count = 0', 'last_error = NULL');
  }
  if (!sets.length) throw bad('Nada que cambiar');
  const { rowCount } = await pool.query(`UPDATE mailboxes SET ${sets.join(', ')} WHERE id = $1`, params);
  if (!rowCount) return res.status(404).json({ error: 'No existe ese buzón' });
  await audit(req.user, 'buzon_editado', { id, campos: Object.keys(req.body).filter((k) => k !== 'password'), clave_cambiada: Boolean(req.body.password) });
  res.json({ ok: true });
}));

router.delete('/:id', handle(async (req, res) => {
  const id = idOf(req.params.id);
  const { rowCount } = await pool.query('DELETE FROM mailboxes WHERE id = $1', [id]);
  if (!rowCount) return res.status(404).json({ error: 'No existe ese buzón' });
  await audit(req.user, 'buzon_eliminado', { id });
  res.json({ ok: true });
}));

// Comprueba servidor y credenciales (login SMTP). No envía ningún correo.
router.post('/:id/test', handle(async (req, res) => {
  const id = idOf(req.params.id);
  needKey();
  const { rows: [m] } = await pool.query(`SELECT smtp_host AS "smtpHost", smtp_port AS "smtpPort", smtp_secure AS "smtpSecure", smtp_user AS "smtpUser", smtp_pass_enc AS "smtpPassEnc" FROM mailboxes WHERE id = $1`, [id]);
  if (!m) return res.status(404).json({ error: 'No existe ese buzón' });
  try { await transport.for(m).verify(); res.json({ ok: true }); }
  catch (e) { res.status(502).json({ ok: false, error: String(e.message).replace(/\s+/g, ' ').slice(0, 200) }); }
}));

// Comprueba el login IMAP (lectura de respuestas). No lee ni mueve ningún mensaje.
router.post('/:id/test-imap', handle(async (req, res) => {
  const id = idOf(req.params.id);
  needKey();
  const { rows: [m] } = await pool.query(`SELECT smtp_user AS "smtpUser", smtp_pass_enc AS "smtpPassEnc", imap_host AS "imapHost", imap_port AS "imapPort", imap_secure AS "imapSecure", imap_user AS "imapUser" FROM mailboxes WHERE id = $1`, [id]);
  if (!m) return res.status(404).json({ error: 'No existe ese buzón' });
  if (!m.imapHost) throw bad('Este buzón no tiene servidor IMAP');
  try { await transport.imap(m); res.json({ ok: true }); }
  catch (e) { res.status(502).json({ ok: false, error: String(e.message).replace(/\s+/g, ' ').slice(0, 200) }); }
}));

export default router;
