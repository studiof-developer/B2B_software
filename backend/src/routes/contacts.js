import { Router } from 'express';
import multer from 'multer';
import crypto from 'crypto';
import { pool } from '../db.js';
import { audit } from '../audit.js';
import { getConfig } from '../settings.js';
import { readCsv } from '../csvFile.js';
import { LANGUAGES, LEGAL_BASES, REASON_LABELS, normalizeContacts, reviewContacts, suggestContactMapping } from '../contacts.js';
import { findDeadDomains, isPersonalDomain } from '../emailCheck.js';
import { bad } from '../userRules.js';

// Se monta con requireAuth + admin/comercial.
const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
const handle = (fn) => (req, res, next) => fn(req, res).catch((err) => {
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'El archivo pasa de 10 MB' });
  return err.status ? res.status(err.status).json({ error: err.message }) : next(err);
});
const idOf = (req) => { const id = Number(req.params.id); if (!Number.isInteger(id) || id < 1) throw bad('Identificador inválido'); return id; };

const COLS = `c.id, c.email, c.first_name AS "firstName", c.name, c.title, c.linkedin, c.language, c.country, c.is_purchasing AS "isPurchasing",
  c.personal_allowed AS "personalAllowed", c.email_status AS "emailStatus", c.source, c.legal_basis AS "legalBasis", c.company_id AS "companyId",
  co.name AS "companyName", c.created_at AS "createdAt"`;

function allowedPersonal(body) {
  if (!body?.allowPersonal) return new Set();
  try { const list = JSON.parse(body.allowPersonal); return new Set(Array.isArray(list) ? list.map((e) => String(e).trim().toLowerCase()) : []); }
  catch { throw bad('allowPersonal debe ser una lista JSON'); }
}

// Lee el CSV y decide, contacto por contacto, qué se acepta y qué no (con motivo). No escribe nada.
async function review(req) {
  const { rows, headers } = readCsv(req.file);
  const mapping = suggestContactMapping(headers);
  if (!mapping.email) throw bad(`No encontré la columna del correo. Columnas del archivo: ${headers.join(', ')}`);
  const config = await getConfig();
  const contacts = normalizeContacts(rows, mapping, { markets: config.markets });

  const emails = contacts.map((c) => c.email).filter(Boolean);
  const domains = [...new Set(emails.map((e) => e.split('@')[1]))];
  const [{ rows: companies }, { rows: sup }, { rows: existing }] = await Promise.all([
    pool.query('SELECT id, name_norm AS "nameNorm", country, domain FROM companies'),
    pool.query('SELECT email, domain, reason FROM suppressions WHERE email = ANY($1) OR domain = ANY($2)', [emails, domains]),
    pool.query('SELECT email FROM contacts WHERE email = ANY($1)', [emails]),
  ]);
  const allowPersonal = allowedPersonal(req.body);
  const deadDomains = await findDeadDomains(domains.filter((d) => !isPersonalDomain(d)));
  const decisions = reviewContacts(contacts, {
    companies,
    suppressedEmails: new Map(sup.filter((s) => s.email).map((s) => [s.email, s.reason])),
    suppressedDomains: new Map(sup.filter((s) => s.domain).map((s) => [s.domain, s.reason])),
    existingEmails: new Set(existing.map((e) => e.email)),
    deadDomains, allowPersonal,
  });
  return { decisions, total: rows.length };
}

const summarize = (decisions) => {
  const byReason = {};
  for (const d of decisions) for (const r of d.reasons) byReason[REASON_LABELS[r.code]] = (byReason[REASON_LABELS[r.code]] ?? 0) + 1;
  const accepted = decisions.filter((d) => d.status === 'accept');
  return {
    total: decisions.length, accepted: accepted.length, excluded: decisions.length - accepted.length, byReason,
    nonPurchasing: accepted.filter((d) => !d.isPurchasing).length, noCompany: accepted.filter((d) => !d.companyId).length,
  };
};

router.post('/check', upload.single('file'), handle(async (req, res) => {
  const { decisions } = await review(req);
  const view = (d) => ({
    row: d.row, email: d.rawEmail, name: d.name, title: d.title, companyName: d.companyName, companyId: d.companyId, isPurchasing: d.isPurchasing,
    status: d.status, reasons: d.reasons, notes: d.notes, personalOnly: d.reasons.length === 1 && d.reasons[0].code === 'personal',
  });
  // Primero los excluidos (lo que hay que mirar) y luego los aceptados; tope de 1000 filas para no enviar archivos enormes a la pantalla.
  const ordered = [...decisions.filter((d) => d.status === 'exclude'), ...decisions.filter((d) => d.status === 'accept')];
  res.json({ summary: summarize(decisions), rows: ordered.slice(0, 1000).map(view), truncated: ordered.length > 1000 });
}));

router.post('/import', upload.single('file'), handle(async (req, res) => {
  const legalBasis = req.body?.legalBasis;
  if (!LEGAL_BASES.includes(legalBasis)) throw bad('Elige la base legal con la que tienes estos contactos');
  const source = String(req.body?.source ?? '').trim().slice(0, 60) || 'csv';
  if (!req.file) throw bad('Falta el archivo');
  const allow = allowedPersonal(req.body);
  const fileHash = crypto.createHash('sha256').update(req.file.buffer).update(String([...allow].sort())).digest('hex');
  const { rows: [dup] } = await pool.query("SELECT id FROM import_batches WHERE kind = 'contactos' AND file_hash = $1", [fileHash]);
  if (dup) throw Object.assign(new Error('Este archivo de contactos ya se importó'), { status: 409 });

  const { decisions, total } = await review(req);
  const accepted = decisions.filter((d) => d.status === 'accept');
  if (!accepted.length) throw bad('Ningún contacto se puede importar: revisa los motivos');

  const summary = summarize(decisions);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [batch] } = await client.query(
      `INSERT INTO import_batches (kind, source, filename, file_hash, rows_total, rows_ok, warnings, user_id)
       VALUES ('contactos', $1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [source, req.file.originalname.slice(0, 200), fileHash, total, accepted.length, JSON.stringify(summary.byReason), req.user.id]);
    let imported = 0;
    for (const c of accepted) {
      const { rowCount } = await client.query(
        `INSERT INTO contacts (company_id, email, first_name, name, title, linkedin, language, country, is_purchasing, personal_allowed, source, legal_basis, batch_id, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) ON CONFLICT (email) DO NOTHING`,
        [c.companyId, c.email, c.firstName, c.name, c.title, c.linkedin, c.language, c.country, c.isPurchasing, allow.has(c.email), source, legalBasis, batch.id, req.user.id]);
      imported += rowCount;
    }
    await client.query('COMMIT');
    await audit(req.user, 'contactos_importados', { batch: batch.id, importados: imported, excluidos: summary.excluded, baseLegal: legalBasis });
    res.status(201).json({ batchId: batch.id, imported, summary });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}));

router.get('/', handle(async (req, res) => {
  const q = req.query;
  const where = [];
  const params = [];
  const add = (sql, v) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };
  if (q.q) {
    params.push(String(q.q).toLowerCase().trim());
    const n = params.length;
    where.push(`(lower(c.name) LIKE '%' || $${n} || '%' OR c.email LIKE '%' || $${n} || '%' OR lower(c.title) LIKE '%' || $${n} || '%')`);
  }
  if (q.status) add('c.email_status = ?', String(q.status));
  if (q.purchasing === '1' || q.purchasing === '0') add('c.is_purchasing = ?', q.purchasing === '1');
  if (q.companyId) add('c.company_id = ?', Number(q.companyId) || 0);
  if (q.noCompany === '1') where.push('c.company_id IS NULL');
  const pageSize = Math.min(100, Math.max(1, Number(q.pageSize) || 25));
  const page = Math.max(1, Number(q.page) || 1);
  const sqlWhere = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [{ rows }, { rows: [{ total }] }] = await Promise.all([
    pool.query(`SELECT ${COLS} FROM contacts c LEFT JOIN companies co ON co.id = c.company_id ${sqlWhere} ORDER BY c.created_at DESC, c.id DESC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`, params),
    pool.query(`SELECT count(*)::int AS total FROM contacts c ${sqlWhere}`, params),
  ]);
  res.json({ items: rows, total, page, pageSize });
}));

// El correo no se edita (sería otra persona): se elimina y se carga de nuevo.
router.patch('/:id', handle(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) throw bad('Identificador inválido');
  const b = req.body ?? {};
  if (b.language !== undefined && !LANGUAGES.includes(b.language)) throw bad('Idioma no válido');
  const text = (v, max) => (v === undefined ? undefined : String(v).trim().slice(0, max) || null);
  const { rows: [row] } = await pool.query(
    `UPDATE contacts SET name = COALESCE($2, name), first_name = COALESCE($3, first_name), title = COALESCE($4, title),
       language = COALESCE($5, language), is_purchasing = COALESCE($6, is_purchasing) WHERE id = $1 RETURNING id`,
    [id, text(b.name, 100) ?? null, text(b.firstName, 60) ?? null, text(b.title, 120) ?? null, b.language ?? null, typeof b.isPurchasing === 'boolean' ? b.isPurchasing : null]);
  if (!row) throw Object.assign(new Error('No existe ese contacto'), { status: 404 });
  await audit(req.user, 'contacto_modificado', { id });
  const { rows: [out] } = await pool.query(`SELECT ${COLS} FROM contacts c LEFT JOIN companies co ON co.id = c.company_id WHERE c.id = $1`, [id]);
  res.json(out);
}));

// Derecho de acceso: todo lo que la app guarda de esa persona. Las fases de envío y respuestas agregarán aquí sus tablas.
async function personData(id) {
  const { rows: [contact] } = await pool.query(`SELECT ${COLS} FROM contacts c LEFT JOIN companies co ON co.id = c.company_id WHERE c.id = $1`, [id]);
  if (!contact) return null;
  const { rows: [batch] } = await pool.query(
    'SELECT b.id, b.source, b.filename, b.created_at AS "createdAt" FROM import_batches b JOIN contacts c ON c.batch_id = b.id WHERE c.id = $1', [id]);
  const { rows: [sup] } = await pool.query('SELECT reason, created_at AS "createdAt" FROM suppressions WHERE email = $1', [contact.email]);
  return { generatedAt: new Date().toISOString(), contact, importBatch: batch ?? null, suppression: sup ?? null };
}

router.get('/:id/export', handle(async (req, res) => {
  const data = await personData(idOf(req));
  if (!data) throw Object.assign(new Error('No existe ese contacto'), { status: 404 });
  await audit(req.user, 'contacto_exportado', { id: data.contact.id });
  res.set('Content-Disposition', `attachment; filename="contacto-${data.contact.id}.json"`).json(data);
}));

// Derecho de supresión. Por defecto deja solo la dirección en la lista de bajas para que no vuelva a cargarse (?block=0 para no hacerlo).
router.delete('/:id', handle(async (req, res) => {
  const id = idOf(req);
  const block = req.query.block !== '0';
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [c] } = await client.query('DELETE FROM contacts WHERE id = $1 RETURNING email, company_id', [id]);
    if (!c) { await client.query('ROLLBACK'); throw Object.assign(new Error('No existe ese contacto'), { status: 404 }); }
    if (block) await client.query("INSERT INTO suppressions (email, reason) VALUES ($1, 'supresión de datos') ON CONFLICT DO NOTHING", [c.email]);
    await client.query('COMMIT');
    // el registro no guarda el correo: solo id, empresa y si quedó bloqueado
    await audit(req.user, 'contacto_eliminado', { id, empresa: c.company_id, bloqueado: block });
    res.json({ ok: true, blocked: block });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}));

export default router;
