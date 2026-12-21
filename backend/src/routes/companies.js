import { Router } from 'express';
import { pool } from '../db.js';
import { requireRole } from '../auth.js';
import { audit } from '../audit.js';
import { bad } from '../userRules.js';

// Se monta con requireAuth + admin/comercial.
const router = Router();
const handle = (fn) => (req, res, next) => fn(req, res).catch((err) => (err.status ? res.status(err.status).json({ error: err.message }) : next(err)));

export const STAGES = ['nuevo', 'calificado', 'contactado', 'respondio', 'cotizando', 'pedido_prueba', 'cliente', 'descartado'];
const SORTS = { score: 'score DESC', units: 'total_units DESC', unitValue: 'unit_value DESC NULLS LAST', name: 'name ASC', recent: 'last_shipment DESC NULLS LAST' };
const COLS = `id, name, country, domain, website, hs_codes AS "hsCodes", total_units::float8 AS "totalUnits", total_value_usd::float8 AS "totalValueUsd",
  unit_value::float8 AS "unitValue", shipments, last_shipment::text AS "lastShipment", suppliers, score, reasons,
  passes_filter AS "passesFilter", stage, discard_reason AS "discardReason", owner_id AS "ownerId"`;

const num = (v, label) => { if (v === undefined || v === '') return null; const n = Number(v); if (!Number.isFinite(n)) throw bad(`${label} no es un número`); return n; };

router.get('/', handle(async (req, res) => {
  const q = req.query;
  const where = [];
  const params = [];
  const add = (sql, v) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };
  if (q.q) add("name_norm LIKE '%' || ? || '%'", String(q.q).toLowerCase().trim());
  if (q.country) add('country = ?', String(q.country).toUpperCase());
  if (q.stage) { if (!STAGES.includes(q.stage)) throw bad('Etapa no válida'); add('stage = ?', q.stage); }
  else if (q.includeDiscarded !== '1') where.push("stage <> 'descartado'");
  if (num(q.minUnits, 'Unidades mínimas') !== null) add('total_units >= ?', num(q.minUnits));
  if (num(q.minScore, 'Puntaje mínimo') !== null) add('score >= ?', num(q.minScore));
  if (num(q.minUnitValue, 'Valor unitario mínimo') !== null) add('unit_value >= ?', num(q.minUnitValue));
  if (num(q.maxUnitValue, 'Valor unitario máximo') !== null) add('unit_value <= ?', num(q.maxUnitValue));
  if (q.passes === '1') where.push('passes_filter');
  const order = SORTS[q.sort] ?? SORTS.score; // lista blanca: el orden nunca viene de texto libre
  const pageSize = Math.min(100, Math.max(1, Number(q.pageSize) || 25));
  const page = Math.max(1, Number(q.page) || 1);
  const sqlWhere = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [{ rows }, { rows: [{ total }] }] = await Promise.all([
    pool.query(`SELECT ${COLS} FROM companies ${sqlWhere} ORDER BY ${order}, id LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`, params),
    pool.query(`SELECT count(*)::int AS total FROM companies ${sqlWhere}`, params),
  ]);
  res.json({ items: rows, total, page, pageSize });
}));

// Calificar, descartar (con motivo obligatorio) o reabrir. Las demás etapas del embudo se mueven en la fase 8.
router.patch('/:id', requireRole('admin', 'comercial'), handle(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) throw bad('Identificador inválido');
  const { stage } = req.body ?? {};
  if (!STAGES.includes(stage)) throw bad('Etapa no válida');
  const reason = String(req.body.discardReason ?? '').trim().slice(0, 300);
  if (stage === 'descartado' && !reason) throw bad('Escribe el motivo del descarte');
  const { rows: [before] } = await pool.query('SELECT stage FROM companies WHERE id = $1', [id]);
  if (!before) throw Object.assign(new Error('No existe esa empresa'), { status: 404 });
  const { rows: [row] } = await pool.query(
    `UPDATE companies SET stage = $2, discard_reason = $3 WHERE id = $1 RETURNING ${COLS}`,
    [id, stage, stage === 'descartado' ? reason : null]);
  await audit(req.user, 'empresa_etapa', { id, antes: before.stage, despues: stage, motivo: reason || undefined });
  res.json(row);
}));

export default router;
