import { parse } from 'csv-parse/sync';
import { decodeCsv, detectDelimiter } from './customs.js';
import { bad } from './userRules.js';

const MAX_ROWS = 100000; // shortcut: el archivo se lee entero en memoria; para más filas, procesar por trozos.

// Lee el CSV subido (multer en memoria) y devuelve sus filas como objetos por encabezado.
export function readCsv(file) {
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
