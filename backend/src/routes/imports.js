import { Router } from 'express';
import multer from 'multer';
import crypto from 'crypto';
import { parse } from 'csv-parse/sync';
import { pool } from '../db.js';
import { requireRole } from '../auth.js';
import { audit } from '../audit.js';
import { getConfig } from '../settings.js';
import { saveImport, undoImport } from '../companiesStore.js';
import { SOURCES, decodeCsv, detectDelimiter, normalizeRows, suggestMapping, summarizeWarnings, validateMapping } from '../customs.js';
import { bad } from '../userRules.js';

// Se monta con requireAuth. Cargar y ver lotes: admin y comercial. Deshacer un lote: solo admin.
const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 1 } });
const MAX_ROWS = 100000; // shortcut: el archivo se lee entero en memoria; para más filas, procesar por trozos.
const handle = (fn) => (req, res, next) => fn(req, res).catch((err) => {
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'El archivo pasa de 25 MB' });
  return err.status ? res.status(err.status).json({ error: err.message }) : next(err);
});
const staff = requireRole('admin', 'comercial');

function readCsv(file) {
  if (!file) throw bad('Falta el archivo');
  if (!/\.(csv|txt)$/i.test(file.originalname)) throw bad('Por ahora solo CSV: en Excel usa Archivo → Guardar como → CSV');
  const text = decodeCsv(file.buffer).replace(/^\uFEFF/, '');
  let rows;
  try {
    rows = parse(text, { columns: true, skip_empty_lines: true, relax_column_count: true, trim: true, delimiter: detectDelimiter(text) });
  } catch (err) { throw bad(`No pude leer el CSV: ${err.message}`); }
  if (!rows.length) throw bad('El archivo no tiene filas');
  if (rows.length > MAX_ROWS) throw bad(`El archivo tiene más de ${MAX_ROWS} filas: divídelo`);
  return { rows, headers: Object.keys(rows[0]) };
}

const sourceOf = (v) => { if (!SOURCES.includes(v)) throw bad(`La fuente debe ser una de: ${SOURCES.join(', ')}`); return v; };

async function savedMappings() {
  const { rows: [r] } = await pool.query("SELECT value FROM app_settings WHERE key = 'import_mappings'");
  return r?.value ?? {};
}

// Paso 1: lee el archivo y propone el mapeo (el guardado de esa fuente si existe), sin guardar nada.
router.post('/preview', staff, upload.single('file'), handle(async (req, res) => {
  const { rows, headers } = readCsv(req.file);
  const source = sourceOf(req.body?.source);
  const saved = (await savedMappings())[source];
  const useSaved = saved && Object.values(saved).every((h) => h === null || headers.includes(h));
  res.json({ headers, total: rows.length, sample: rows.slice(0, 5), mapping: useSaved ? saved : suggestMapping(headers), fromSaved: Boolean(useSaved) });
}));

// Paso 2: con el mapeo confirmado, importa. Recuerda el mapeo por fuente.
router.post('/', staff, upload.single('file'), handle(async (req, res) => {
  const { rows, headers } = readCsv(req.file);
  const source = sourceOf(req.body?.source);
  const defaultCountry = String(req.body?.defaultCountry ?? '').trim() || null;
  let rawMapping;
  try { rawMapping = JSON.parse(req.body?.mapping ?? ''); } catch { throw bad('Falta el mapeo de columnas'); }
  const mapping = validateMapping(rawMapping, headers, { defaultCountry });

  const config = await getConfig();
  const { records, warnings } = normalizeRows(rows, mapping, { markets: config.markets, hsCodes: config.hsCodes, defaultCountry });
  if (!records.length) throw bad('Ninguna fila se pudo importar: revisa el mapeo de columnas');

  const fileHash = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
  const { rows: [dup] } = await pool.query("SELECT id, created_at FROM import_batches WHERE kind = 'aduana' AND file_hash = $1", [fileHash]);
  if (dup) throw Object.assign(new Error(`Este archivo ya se importó el ${dup.created_at.toISOString().slice(0, 10)} (lote ${dup.id}). Si fue un error, deshaz ese lote primero.`), { status: 409 });

  const summary = summarizeWarnings(warnings);
  const result = await saveImport({ user: req.user, source, filename: req.file.originalname.slice(0, 200), fileHash, totalRows: rows.length, records, warnings: summary, config });
  await pool.query(
    `INSERT INTO app_settings (key, value, updated_by) VALUES ('import_mappings', $1::jsonb, $2)
     ON CONFLICT (key) DO UPDATE SET value = app_settings.value || $1::jsonb, updated_by = $2, updated_at = now()`,
    [JSON.stringify({ [source]: mapping }), req.user.id]);
  await audit(req.user, 'importacion_aduana', { batch: result.batchId, source, archivo: req.file.originalname, filas: rows.length, importadas: records.length, empresas: result.companies });
  res.status(201).json({ ...result, rowsTotal: rows.length, rowsOk: records.length, warnings: summary });
}));

router.get('/', staff, handle(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT b.id, b.source, b.filename, b.rows_total AS "rowsTotal", b.rows_ok AS "rowsOk", b.warnings, b.created_at AS "createdAt", u.username
     FROM import_batches b LEFT JOIN users u ON u.id = b.user_id WHERE b.kind = 'aduana' ORDER BY b.id DESC LIMIT 50`);
  res.json(rows);
}));

router.delete('/:id', requireRole('admin'), handle(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) throw bad('Identificador inválido');
  if (!(await undoImport(id, await getConfig()))) throw Object.assign(new Error('No existe ese lote'), { status: 404 });
  await audit(req.user, 'importacion_deshecha', { batch: id });
  res.json({ ok: true });
}));

export default router;
