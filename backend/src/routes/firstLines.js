import { Router } from 'express';
import { pool } from '../db.js';
import { audit } from '../audit.js';
import { getConfig } from '../settings.js';
import { bad } from '../userRules.js';
import { FIRST_LINE_MAX, FIRST_LINE_MIN, generateFirstLine, getClient, getModel } from '../ai.js';
import { CLAIM_RE } from '../templates.js';

// Se monta con requireAuth + admin/comercial.
const router = Router();
const handle = (fn) => (req, res, next) => fn(req, res).catch((err) => (err.status ? res.status(err.status).json({ error: err.message }) : next(err)));
const idOf = (v) => { const id = Number(v); if (!Number.isInteger(id) || id < 1) throw bad('Identificador inválido'); return id; };
const MAX_BATCH = 20;   // shortcut: lote corto por petición para no pasar el tiempo del navegador; si se necesita volumen, pasar a un trabajador en segundo plano
const PARALLEL = 4;

router.get('/status', (req, res) => res.json({ aiEnabled: Boolean(getClient()), model: getModel() }));

router.get('/', handle(async (req, res) => {
  const where = ['1=1']; const params = [];
  if (['borrador', 'aprobada'].includes(req.query.status)) { params.push(req.query.status); where.push(`fl.status = $${params.length}`); }
  const { rows } = await pool.query(`
    SELECT fl.contact_id AS "contactId", fl.text, fl.status, fl.model, fl.updated_at AS "updatedAt", c.name, c.title, co.name AS "companyName"
    FROM first_lines fl JOIN contacts c ON c.id = fl.contact_id LEFT JOIN companies co ON co.id = c.company_id
    WHERE ${where.join(' AND ')} ORDER BY fl.updated_at DESC LIMIT 200`, params);
  res.json(rows);
}));

// Genera borradores. Nunca pisa una línea ya aprobada. La IA recibe nombre de empresa, país, cargo y datos de aduana; jamás el correo.
router.post('/generate', handle(async (req, res) => {
  const client = getClient();
  if (!client) return res.status(503).json({ error: 'La IA no está configurada: falta ANTHROPIC_API_KEY en el servidor' });
  const ids = [...new Set(Array.isArray(req.body?.contactIds) ? req.body.contactIds.map(idOf) : [])];
  if (!ids.length || ids.length > MAX_BATCH) throw bad(`Elige de 1 a ${MAX_BATCH} contactos por vez`);

  const config = await getConfig();
  const { rows: contacts } = await pool.query(`
    SELECT c.id, c.title, c.country, c.language, co.name AS "companyName", co.hs_codes AS "hsCodes", co.shipments, co.last_shipment AS "lastShipment", fl.status AS "lineStatus"
    FROM contacts c LEFT JOIN companies co ON co.id = c.company_id LEFT JOIN first_lines fl ON fl.contact_id = c.id WHERE c.id = ANY($1)`, [ids]);
  const todo = contacts.filter((c) => c.lineStatus !== 'aprobada');
  const skipped = contacts.length - todo.length;
  const failed = [];
  let generated = 0;
  const model = getModel();

  const one = async (c) => {
    try {
      const r = await generateFirstLine({
        client, model, config, contact: c,
        company: c.companyName ? { name: c.companyName, hsCodes: c.hsCodes, shipments: c.shipments, lastShipment: c.lastShipment } : null,
      });
      if (!r.text) return failed.push({ contactId: c.id, reason: r.reason });
      await pool.query(
        `INSERT INTO first_lines (contact_id, text, status, model, updated_by) VALUES ($1, $2, 'borrador', $3, $4)
         ON CONFLICT (contact_id) DO UPDATE SET text = $2, status = 'borrador', model = $3, updated_by = $4, updated_at = now()`,
        [c.id, r.text, r.model, req.user.id]);
      generated += 1;
    } catch (err) {
      if (err.status === 401 || err.status === 403) throw Object.assign(new Error('La clave de la IA no es válida o no tiene permiso'), { status: 502 });
      console.error('primera línea:', err.status ?? '', err.message); // el mensaje del SDK no incluye la clave
      failed.push({ contactId: c.id, reason: 'No se pudo generar; intenta de nuevo' });
    }
  };
  for (let i = 0; i < todo.length; i += PARALLEL) await Promise.all(todo.slice(i, i + PARALLEL).map(one));

  await audit(req.user, 'primeras_lineas_generadas', { pedidos: ids.length, generadas: generated, modelo: model });
  res.json({ generated, skipped, failed });
}));

// Edita el texto y/o aprueba. Una persona siempre lee antes de aprobar: aprobar exige el texto final.
router.put('/:contactId', handle(async (req, res) => {
  const contactId = idOf(req.params.contactId);
  const text = String(req.body?.text ?? '').replace(/\s+/g, ' ').trim();
  if (text.length < FIRST_LINE_MIN || text.length > FIRST_LINE_MAX) throw bad(`La línea va de ${FIRST_LINE_MIN} a ${FIRST_LINE_MAX} caracteres`);
  if (CLAIM_RE.test(text)) throw bad('No incluyas afirmaciones de arancel en la primera línea');
  const status = req.body?.approve ? 'aprobada' : 'borrador';
  const { rows: [prev] } = await pool.query('SELECT text, model FROM first_lines WHERE contact_id = $1', [contactId]);
  const { rowCount } = await pool.query('SELECT 1 FROM contacts WHERE id = $1', [contactId]);
  if (!rowCount) return res.status(404).json({ error: 'No existe ese contacto' });
  // Si la persona cambió el texto, ya no es de la IA.
  const model = prev && prev.text === text ? prev.model : null;
  await pool.query(
    `INSERT INTO first_lines (contact_id, text, status, model, updated_by) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (contact_id) DO UPDATE SET text = $2, status = $3, model = $4, updated_by = $5, updated_at = now()`,
    [contactId, text, status, model, req.user.id]);
  if (status === 'aprobada') await audit(req.user, 'primera_linea_aprobada', { contactId });
  res.json({ ok: true, status });
}));

router.delete('/:contactId', handle(async (req, res) => {
  await pool.query('DELETE FROM first_lines WHERE contact_id = $1', [idOf(req.params.contactId)]);
  res.json({ ok: true });
}));

export default router;
