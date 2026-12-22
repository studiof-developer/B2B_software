import { Router } from 'express';
import { pool } from '../db.js';
import { audit } from '../audit.js';
import { createLimiter } from '../rateLimit.js';

// Público (sin sesión): el comprador se da de baja desde el enlace del correo. El token es aleatorio de 192 bits.
// GET solo muestra una página de confirmación (los escáneres de correo abren enlaces sin que nadie los pida);
// la baja ocurre con POST, que también es el "un clic" de la cabecera List-Unsubscribe.
const router = Router();
const limiter = createLimiter({ max: 30, windowMs: 15 * 60 * 1000 });
const T = {
  en: { title: 'Unsubscribe', ask: 'Confirm that you no longer want to receive emails from us.', btn: 'Unsubscribe', done: 'Done. You will not receive more emails from us.' },
  es: { title: 'Darse de baja', ask: 'Confirma que ya no quieres recibir correos nuestros.', btn: 'Darme de baja', done: 'Listo. No recibirás más correos nuestros.' },
  pt: { title: 'Cancelar inscrição', ask: 'Confirme que não deseja mais receber e-mails nossos.', btn: 'Cancelar inscrição', done: 'Pronto. Você não receberá mais e-mails nossos.' },
};
const page = (res, status, lang, body) => {
  const t = T[lang] ?? T.en;
  res.status(status).set({ 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'" })
    .send(`<!doctype html><html lang="${lang}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${t.title}</title>
<style>body{font-family:system-ui,sans-serif;background:#f5f5f7;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0}main{background:#fff;border-radius:20px;padding:32px;max-width:380px;box-shadow:0 8px 30px rgba(0,0,0,.08);text-align:center}button{background:#4338ca;color:#fff;border:0;border-radius:12px;padding:12px 22px;font-size:15px;font-weight:600;cursor:pointer}</style>
<main><h1 style="font-size:20px">${t.title}</h1>${body(t)}</main></html>`);
};

const lookup = async (token) => {
  const { rows: [r] } = await pool.query(
    `SELECT e.contact_id AS "contactId", c.email, c.language FROM emails e LEFT JOIN contacts c ON c.id = e.contact_id WHERE e.unsub_token = $1`, [String(token).slice(0, 100)]);
  return r;
};

router.get('/:token', async (req, res, next) => {
  try {
    if (limiter.blocked(req.ip)) return res.status(429).send('Too many requests');
    limiter.fail(req.ip);
    const r = await lookup(req.params.token);
    if (!r) return page(res, 404, 'en', () => '<p>Link not valid.</p>');
    page(res, 200, r.language, (t) => `<p>${t.ask}</p><form method="post"><button>${t.btn}</button></form>`);
  } catch (e) { next(e); }
});

router.post('/:token', async (req, res, next) => {
  try {
    if (limiter.blocked(req.ip)) return res.status(429).send('Too many requests');
    limiter.fail(req.ip);
    const r = await lookup(req.params.token);
    if (!r) return page(res, 404, 'en', () => '<p>Link not valid.</p>');
    if (r.contactId && r.email) {
      await pool.query("INSERT INTO suppressions (email, reason) VALUES ($1, 'baja solicitada por el comprador') ON CONFLICT DO NOTHING", [r.email]);
      await pool.query("UPDATE contacts SET email_status = 'baja' WHERE id = $1", [r.contactId]);
      await pool.query("UPDATE enrollments SET status = 'detenida', last_error = 'Se dio de baja' WHERE contact_id = $1 AND status IN ('activa', 'pausada', 'bloqueada')", [r.contactId]);
      await audit(null, 'baja_recibida', { contactId: r.contactId }); // sin el correo
    }
    page(res, 200, r.language, (t) => `<p>${t.done}</p>`);
  } catch (e) { next(e); }
});

export default router;
