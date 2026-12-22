import { Router } from 'express';
import { pool } from '../db.js';
import { audit } from '../audit.js';
import { getConfig } from '../settings.js';
import { bad } from '../userRules.js';
import { buildValues, renderMessage, validateSteps, VARIABLES } from '../templates.js';

// Se monta con requireAuth + admin/comercial.
const router = Router();
const handle = (fn) => (req, res, next) => fn(req, res).catch((err) => (err.status ? res.status(err.status).json({ error: err.message }) : next(err)));
const idOf = (v) => { const id = Number(v); if (!Number.isInteger(id) || id < 1) throw bad('Identificador inválido'); return id; };
const cleanName = (v) => { const n = String(v ?? '').trim(); if (!n || n.length > 100) throw bad('El nombre va de 1 a 100 caracteres'); return n; };

router.get('/variables', (req, res) => res.json(VARIABLES));

router.get('/', handle(async (req, res) => {
  const { rows } = await pool.query(`
    SELECT s.id, s.name, s.created_at AS "createdAt",
      COALESCE(json_agg(json_build_object('step', t.step, 'language', t.language, 'subject', t.subject, 'body', t.body)
        ORDER BY t.step, t.language) FILTER (WHERE t.id IS NOT NULL), '[]') AS steps
    FROM sequences s LEFT JOIN sequence_steps t ON t.sequence_id = s.id GROUP BY s.id ORDER BY s.id`);
  res.json(rows);
}));

router.post('/', handle(async (req, res) => {
  const name = cleanName(req.body?.name);
  try {
    const { rows: [s] } = await pool.query('INSERT INTO sequences (name, created_by) VALUES ($1, $2) RETURNING id, name', [name, req.user.id]);
    await audit(req.user, 'secuencia_creada', { id: s.id, name });
    res.status(201).json({ ...s, steps: [] });
  } catch (e) {
    if (e.code === '23505') throw bad('Ya existe una secuencia con ese nombre');
    throw e;
  }
}));

// Reemplaza todos los pasos de una vez (el editor manda la secuencia completa).
router.put('/:id', handle(async (req, res) => {
  const id = idOf(req.params.id);
  const name = cleanName(req.body?.name);
  const steps = validateSteps(req.body?.steps);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('UPDATE sequences SET name = $2 WHERE id = $1', [id, name]);
    if (!rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'No existe esa secuencia' }); }
    await client.query('DELETE FROM sequence_steps WHERE sequence_id = $1', [id]);
    for (const s of steps) {
      await client.query('INSERT INTO sequence_steps (sequence_id, step, language, subject, body) VALUES ($1, $2, $3, $4, $5)', [id, s.step, s.language, s.subject, s.body]);
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    if (e.code === '23505') throw bad('Ya existe una secuencia con ese nombre');
    throw e;
  } finally { client.release(); }
  await audit(req.user, 'secuencia_editada', { id, name, pasos: steps.length });
  res.json({ ok: true });
}));

router.delete('/:id', handle(async (req, res) => {
  const id = idOf(req.params.id);
  const { rowCount } = await pool.query('DELETE FROM sequences WHERE id = $1', [id]);
  if (!rowCount) return res.status(404).json({ error: 'No existe esa secuencia' });
  await audit(req.user, 'secuencia_eliminada', { id });
  res.json({ ok: true });
}));

// Vista previa con datos reales de un contacto. Si falta algo, no falla: dice qué falta (es lo mismo que bloquearía el envío).
router.post('/:id/preview', handle(async (req, res) => {
  const id = idOf(req.params.id);
  const contactId = idOf(req.body?.contactId);
  const stepNo = Number(req.body?.step);
  const { rows: [c] } = await pool.query(`
    SELECT c.first_name AS "firstName", c.name, c.title, c.country, c.language, co.name AS "companyName", fl.text AS "firstLine", fl.status AS "firstLineStatus"
    FROM contacts c LEFT JOIN companies co ON co.id = c.company_id LEFT JOIN first_lines fl ON fl.contact_id = c.id WHERE c.id = $1`, [contactId]);
  if (!c) return res.status(404).json({ error: 'No existe ese contacto' });
  const language = req.body?.language ?? c.language;
  const { rows: [t] } = await pool.query('SELECT subject, body FROM sequence_steps WHERE sequence_id = $1 AND step = $2 AND language = $3', [id, stepNo, language]);
  if (!t) return res.status(404).json({ error: `La secuencia no tiene el paso ${stepNo || '?'} en el idioma ${language}` });

  const config = await getConfig();
  // Una primera línea en borrador se ve en la vista previa, pero no cuenta como lista para enviar.
  const values = buildValues({ contact: c, company: c.companyName ? { name: c.companyName } : null, config, firstLine: c.firstLine, senderName: req.user.fullName });
  const msg = renderMessage({ ...t, language }, values, '{enlace de baja: lo genera el envío}');
  const draft = c.firstLineStatus === 'borrador';
  res.json({ ...msg, language, firstLineDraft: draft, ready: msg.ready && !draft && Boolean(values.firstLine || !/\{\{\s*firstLine\s*\}\}/.test(t.subject + t.body)) });
}));

export default router;
