import { Router } from 'express';
import { pool } from '../db.js';
import { audit } from '../audit.js';
import { bad } from '../userRules.js';
import { getConfig } from '../settings.js';
import { canMove, quoteTotal, quoteWarnings, stageAfterQuote } from '../quotes.js';

// Se monta con requireAuth + admin/comercial.
const router = Router();
const handle = (fn) => (req, res, next) => fn(req, res).catch((err) => (err.status ? res.status(err.status).json({ error: err.message }) : next(err)));
const idOf = (v) => { const id = Number(v); if (!Number.isInteger(id) || id < 1) throw bad('Identificador inválido'); return id; };
const notFound = () => Object.assign(new Error('No existe esa cotización'), { status: 404 });

const COLS = `q.id, q.company_id AS "companyId", q.contact_id AS "contactId", q.status, q.product, q.quantity, q.unit_price::float8 AS "unitPrice", q.currency,
  q.incoterm, q.payment_terms AS "paymentTerms", q.lead_days AS "leadDays", q.valid_until::text AS "validUntil", q.notes, q.created_at AS "createdAt"`;
const withExtras = (q, config) => ({ ...q, number: `COT-${String(q.id).padStart(4, '0')}`, total: quoteTotal(q), warnings: quoteWarnings(q, config) });

// Las condiciones salen de la configuración; si falta una y la persona no la escribe, no se inventa.
function parse(b, config, partial) {
  const out = {}; const has = (k) => !partial || b[k] !== undefined;
  const text = (k, label, max) => { const v = String(b[k] ?? '').trim(); if (!v) throw bad(`${label} es obligatorio`); out[k] = v.slice(0, max); };
  if (has('product')) text('product', 'El producto', 200);
  if (has('quantity')) { const n = Number(b.quantity); if (!Number.isInteger(n) || n < 1 || n > 10_000_000) throw bad('Cantidad no válida'); out.quantity = n; }
  if (has('unitPrice')) { const n = Number(b.unitPrice); if (!Number.isFinite(n) || n <= 0 || n > 1_000_000) throw bad('Precio no válido'); out.unitPrice = n; }
  if (!partial || b.incoterm !== undefined) { out.incoterm = String(b.incoterm ?? config.incoterm ?? '').trim().slice(0, 20); if (!out.incoterm) throw bad('Falta el incoterm (configúralo o escríbelo)'); }
  if (!partial || b.paymentTerms !== undefined) { out.paymentTerms = String(b.paymentTerms ?? config.paymentTerms ?? '').trim().slice(0, 300); if (!out.paymentTerms) throw bad('Faltan las condiciones de pago (configúralas o escríbelas)'); }
  if (!partial || b.leadDays !== undefined) { const n = Number(b.leadDays ?? config.leadTimes?.productionDays); if (!Number.isInteger(n) || n < 0 || n > 730) throw bad('Falta el plazo de entrega en días'); out.leadDays = n; }
  if (b.validUntil !== undefined) { if (b.validUntil && !/^\d{4}-\d{2}-\d{2}$/.test(b.validUntil)) throw bad('Fecha de validez no válida'); out.validUntil = b.validUntil || null; }
  if (b.notes !== undefined) out.notes = String(b.notes ?? '').trim().slice(0, 2000) || null;
  if (b.contactId !== undefined) out.contactId = b.contactId === null ? null : idOf(b.contactId);
  return out;
}

router.get('/', handle(async (req, res) => {
  const params = []; let where = '';
  if (req.query.companyId) { params.push(idOf(req.query.companyId)); where = 'WHERE q.company_id = $1'; }
  const [{ rows }, config] = await Promise.all([pool.query(`SELECT ${COLS}, co.name AS "companyName" FROM quotes q JOIN companies co ON co.id = q.company_id ${where} ORDER BY q.created_at DESC LIMIT 200`, params), getConfig()]);
  res.json(rows.map((q) => withExtras(q, config)));
}));

router.post('/', handle(async (req, res) => {
  const config = await getConfig();
  const companyId = idOf(req.body?.companyId);
  const { rows: [co] } = await pool.query('SELECT stage FROM companies WHERE id = $1', [companyId]);
  if (!co) throw bad('No existe esa empresa');
  const v = parse(req.body ?? {}, config, false);
  if (v.contactId) { const { rowCount } = await pool.query('SELECT 1 FROM contacts WHERE id = $1 AND company_id = $2', [v.contactId, companyId]); if (!rowCount) throw bad('Ese contacto no es de esta empresa'); }
  const { rows: [q] } = await pool.query(
    `INSERT INTO quotes (company_id, contact_id, product, quantity, unit_price, incoterm, payment_terms, lead_days, valid_until, notes, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [companyId, v.contactId ?? null, v.product, v.quantity, v.unitPrice, v.incoterm, v.paymentTerms, v.leadDays, v.validUntil ?? null, v.notes ?? null, req.user.id]);
  await audit(req.user, 'cotizacion_creada', { id: q.id, companyId });
  const { rows: [row] } = await pool.query(`SELECT ${COLS} FROM quotes q WHERE q.id = $1`, [q.id]);
  res.status(201).json(withExtras(row, config));
}));

// Mientras es borrador se edita todo; después solo cambia de estado (enviada → aceptada/rechazada) y se pueden ajustar las notas.
router.patch('/:id', handle(async (req, res) => {
  const id = idOf(req.params.id); const config = await getConfig();
  const { rows: [cur] } = await pool.query(`SELECT ${COLS} FROM quotes q WHERE q.id = $1`, [id]);
  if (!cur) throw notFound();
  const { status, ...fields } = req.body ?? {};
  if (status === undefined && !Object.keys(fields).length) throw bad('Nada que cambiar');
  if (Object.keys(fields).some((k) => k !== 'notes') && cur.status !== 'borrador') throw bad('Solo se editan las condiciones mientras es borrador');
  const v = parse(fields, config, true);
  if (status !== undefined && !canMove(cur.status, status)) throw bad(`No se puede pasar de ${cur.status} a ${status}`);
  const map = { product: 'product', quantity: 'quantity', unitPrice: 'unit_price', incoterm: 'incoterm', paymentTerms: 'payment_terms', leadDays: 'lead_days', validUntil: 'valid_until', notes: 'notes', contactId: 'contact_id' };
  const sets = []; const params = [id];
  for (const [k, col] of Object.entries(map)) if (v[k] !== undefined) { params.push(v[k]); sets.push(`${col} = $${params.length}`); }
  if (status) { params.push(status); sets.push(`status = $${params.length}`); }
  sets.push('updated_at = now()');
  await pool.query(`UPDATE quotes SET ${sets.join(', ')} WHERE id = $1`, params);
  if (status) {
    const { rows: [co] } = await pool.query('SELECT stage FROM companies WHERE id = $1', [cur.companyId]);
    const next = stageAfterQuote(co.stage, status);
    if (next !== co.stage) { await pool.query('UPDATE companies SET stage = $2 WHERE id = $1', [cur.companyId, next]); await audit(req.user, 'empresa_etapa', { id: cur.companyId, antes: co.stage, despues: next, motivo: `cotización ${status}` }); }
    await audit(req.user, 'cotizacion_estado', { id, antes: cur.status, despues: status });
  }
  const { rows: [row] } = await pool.query(`SELECT ${COLS} FROM quotes q WHERE q.id = $1`, [id]);
  res.json(withExtras(row, config));
}));

router.delete('/:id', handle(async (req, res) => {
  const id = idOf(req.params.id);
  const { rows: [cur] } = await pool.query('SELECT status FROM quotes WHERE id = $1', [id]);
  if (!cur) throw notFound();
  if (cur.status !== 'borrador') throw bad('Solo se borran borradores; una cotización enviada queda como registro');
  await pool.query('DELETE FROM quotes WHERE id = $1', [id]);
  await audit(req.user, 'cotizacion_borrada', { id });
  res.json({ ok: true });
}));

export default router;
