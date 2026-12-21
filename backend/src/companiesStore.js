// Acceso a datos de importadores: guarda un lote, recalcula totales y puntaje de las empresas.
import { pool } from './db.js';
import { aggregate, passesFilter, scoreCompany } from './customs.js';

const CHUNK = 500;

// Recalcula totales, filtro y puntaje de las empresas dadas desde sus filas de aduana, con la configuración actual.
export async function recomputeCompanies(ids, config, db = pool) {
  if (!ids.length) return;
  const { rows } = await db.query(
    `SELECT company_id AS "companyId", hs_code AS "hsCode", supplier, units::float8 AS units,
            value_usd::float8 AS "valueUsd", period::text AS period
     FROM customs_records WHERE company_id = ANY($1)`, [ids]);
  const byCompany = new Map(ids.map((id) => [id, []]));
  for (const r of rows) byCompany.get(r.companyId).push(r);
  // shortcut: un UPDATE por empresa; con decenas de miles de empresas, pasar a un UPDATE ... FROM unnest().
  for (const [id, records] of byCompany) {
    const agg = aggregate(records, config);
    const { score, reasons } = scoreCompany(agg, config);
    await db.query(
      `UPDATE companies SET total_units = $2, total_value_usd = $3, unit_value = $4, shipments = $5, last_shipment = $6,
         suppliers = $7, hs_codes = $8, score = $9, reasons = $10, passes_filter = $11 WHERE id = $1`,
      [id, agg.units, agg.totalValue, agg.unitValue, agg.shipments, agg.lastShipment, JSON.stringify(agg.suppliers),
        agg.hsCodes, score, JSON.stringify(reasons), passesFilter(agg, config)]);
  }
}

// Cuando cambia la configuración (partidas, pedido mínimo, rango FOB, filtro) el puntaje de todas se recalcula.
export async function rescoreAll(config, db = pool) {
  const { rows } = await db.query('SELECT id FROM companies');
  const ids = rows.map((r) => r.id);
  for (let i = 0; i < ids.length; i += 200) await recomputeCompanies(ids.slice(i, i + 200), config, db);
}

// Busca la empresa por país + dominio o por país + nombre normalizado; si no existe la crea. Evita duplicados.
async function resolveCompany(client, r) {
  let id = null;
  if (r.domain) id = (await client.query('SELECT id FROM companies WHERE country = $1 AND domain = $2', [r.country, r.domain])).rows[0]?.id ?? null;
  id ??= (await client.query('SELECT id FROM companies WHERE country = $1 AND name_norm = $2', [r.country, r.nameNorm])).rows[0]?.id ?? null;
  if (id) {
    if (r.domain) await client.query('UPDATE companies SET domain = $2 WHERE id = $1 AND domain IS NULL', [id, r.domain]);
    return id;
  }
  const { rows: [c] } = await client.query(
    'INSERT INTO companies (name, name_norm, country, domain, website) VALUES ($1, $2, $3, $4, $5) RETURNING id',
    [r.companyName, r.nameNorm, r.country, r.domain, r.domain ? `https://${r.domain}` : null]);
  return c.id;
}

// Guarda lote + filas + empresas y recalcula, todo en una transacción: o entra completo o no entra.
export async function saveImport({ user, source, filename, fileHash, totalRows, records, warnings, config }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [batch] } = await client.query(
      `INSERT INTO import_batches (kind, source, filename, file_hash, rows_total, rows_ok, warnings, user_id)
       VALUES ('aduana', $1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [source, filename, fileHash, totalRows, records.length, JSON.stringify(warnings), user.id]);

    const companyIds = new Map(); // país|nombre → id (una consulta por empresa distinta, no por fila)
    for (const r of records) {
      const k = `${r.country}|${r.nameNorm}`;
      if (!companyIds.has(k)) companyIds.set(k, await resolveCompany(client, r));
    }
    for (let i = 0; i < records.length; i += CHUNK) {
      const part = records.slice(i, i + CHUNK);
      const values = part.flatMap((r) => [batch.id, companyIds.get(`${r.country}|${r.nameNorm}`), r.row, r.hsCode, r.origin, r.supplier, r.units, r.valueUsd, r.period]);
      const marks = part.map((_, j) => `(${Array.from({ length: 9 }, (_, c) => `$${j * 9 + c + 1}`).join(',')})`).join(',');
      await client.query(`INSERT INTO customs_records (batch_id, company_id, row_number, hs_code, origin, supplier, units, value_usd, period) VALUES ${marks}`, values);
    }
    const affected = [...new Set(companyIds.values())];
    await recomputeCompanies(affected, config, client);
    await client.query('COMMIT');
    return { batchId: batch.id, companies: affected.length };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Deshace un lote: borra sus filas y recalcula las empresas que tocó. Una empresa que se queda sin filas y sin gestión se borra.
export async function undoImport(batchId, config) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT DISTINCT company_id FROM customs_records WHERE batch_id = $1', [batchId]);
    const ids = rows.map((r) => r.company_id);
    const { rowCount } = await client.query('DELETE FROM import_batches WHERE id = $1', [batchId]);
    if (!rowCount) { await client.query('ROLLBACK'); return false; }
    await client.query(
      `DELETE FROM companies c WHERE c.id = ANY($1) AND c.stage = 'nuevo' AND NOT EXISTS (SELECT 1 FROM customs_records r WHERE r.company_id = c.id)`, [ids]);
    const { rows: left } = await client.query('SELECT id FROM companies WHERE id = ANY($1)', [ids]);
    await recomputeCompanies(left.map((r) => r.id), config, client);
    await client.query('COMMIT');
    return true;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
