// Datos de aduana: normalizar filas, agrupar por empresa, filtrar y puntuar. Lógica pura (sin base de datos ni red).
// OJO: el valor unitario sale de valor ÷ unidades de un embarque que mezcla productos, así que es solo una aproximación.
import { bad } from './userRules.js';

export const SOURCES = ['importyeti', 'veritrade', 'datasur', 'otro'];
export const FIELDS = ['company', 'country', 'hsCode', 'origin', 'supplier', 'units', 'valueUsd', 'date', 'domain'];

const strip = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const key = (s) => strip(s).replace(/[^a-z0-9]/g, '');

// Nombres de columna conocidos (ImportYeti, Veritrade, Datasur y variantes en es/en), ya sin tildes ni signos.
const ALIASES = {
  company: ['consignee', 'consigneename', 'importer', 'importador', 'importadora', 'empresa', 'company', 'companyname', 'consignatario', 'nombreimportador', 'razonsocial', 'comprador', 'buyer'],
  country: ['country', 'pais', 'destinationcountry', 'paisdestino', 'paisimportador', 'consigneecountry'],
  hsCode: ['hscode', 'hs', 'partida', 'partidaarancelaria', 'codigohs', 'ncm', 'fraccion', 'fraccionarancelaria', 'tariffcode'],
  origin: ['origin', 'origincountry', 'paisorigen', 'paisdeorigen', 'countryoforigin'],
  supplier: ['shipper', 'shippername', 'supplier', 'proveedor', 'exportador', 'exporter', 'vendor'],
  units: ['quantity', 'qty', 'units', 'unidades', 'cantidad', 'pieces', 'piezas'],
  valueUsd: ['valueusd', 'valorusd', 'fobusd', 'valorfobusd', 'value', 'valor', 'totalvalue', 'valorfob', 'usdvalue', 'cifusd', 'valorcif'],
  date: ['date', 'fecha', 'arrivaldate', 'fechallegada', 'fechaingreso', 'period', 'periodo'],
  domain: ['website', 'domain', 'dominio', 'sitioweb', 'web', 'url'],
};

// Primera columna cuyo nombre (sin tildes ni signos) coincide con algún alias del campo; cada columna se usa una sola vez.
export function matchHeaders(aliases, headers) {
  const taken = new Set();
  const mapping = {};
  for (const field of Object.keys(aliases)) {
    const header = headers.find((h) => !taken.has(h) && aliases[field].includes(key(h)));
    mapping[field] = header ?? null;
    if (header) taken.add(header);
  }
  return mapping;
}

// Propone el mapeo columna → campo; el usuario lo confirma o corrige en pantalla.
export const suggestMapping = (headers) => matchHeaders(ALIASES, headers);

// El mapeo debe nombrar columnas que existen y traer lo mínimo: empresa y unidades (y país, salvo que se dé uno por defecto).
export function validateMapping(mapping, headers, { defaultCountry } = {}) {
  const clean = {};
  for (const f of FIELDS) {
    const h = mapping?.[f];
    if (h === null || h === undefined || h === '') { clean[f] = null; continue; }
    if (!headers.includes(h)) throw bad(`La columna "${h}" (${f}) no existe en el archivo`);
    clean[f] = h;
  }
  if (!clean.company) throw bad('Falta indicar la columna de la empresa');
  if (!clean.units) throw bad('Falta indicar la columna de unidades');
  if (!clean.country && !defaultCountry) throw bad('Indica la columna del país o un país por defecto');
  return clean;
}

// Primer delimitador más frecuente en la primera línea: Excel en español exporta con ";".
export function detectDelimiter(text) {
  const first = text.split(/\r?\n/, 1)[0];
  const count = (c) => first.split(c).length - 1;
  return [',', ';', '\t'].reduce((best, c) => (count(c) > count(best) ? c : best), ',');
}

// UTF-8; si el archivo no lo es (Excel suele guardar en Windows-1252), se lee como latin1.
export function decodeCsv(buffer) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer); } catch { return buffer.toString('latin1'); }
}

// Acepta "1,234.56", "1.234,56", "$ 1 234" y "USD 12". integer: "12.500" cuenta como 12 500 (unidades, no decimales).
// shortcut: un valor con un solo punto y 3 decimales ("1.234") se lee como decimal salvo integer; mejorar con el formato propio de cada fuente.
export function parseNumber(v, { integer = false } = {}) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v ?? '').trim().replace(/[^\d.,-]/g, '');
  if (!/\d/.test(s)) return null;
  const dot = s.lastIndexOf('.');
  const comma = s.lastIndexOf(',');
  if (dot >= 0 && comma >= 0) s = dot > comma ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.');
  else if (comma >= 0) s = /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  else if (dot >= 0 && (s.split('.').length > 2 || (integer && /^-?\d{1,3}\.\d{3}$/.test(s)))) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// AAAA-MM-DD, AAAA-MM y DD/MM/AAAA (día primero, como las fuentes latinoamericanas). Devuelve AAAA-MM-DD o null.
export function parseDate(v) {
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  let y, mo, d;
  if (m) [, y, mo, d] = m;
  else if ((m = s.match(/^(\d{4})-(\d{2})$/))) { [, y, mo] = m; d = '01'; }
  else if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/))) [, d, mo, y] = m;
  else return null;
  const date = new Date(Date.UTC(+y, +mo - 1, +d));
  if (date.getUTCFullYear() !== +y || date.getUTCMonth() !== +mo - 1 || date.getUTCDate() !== +d) return null;
  return date.toISOString().slice(0, 10);
}

const SUFFIXES = new Set(['inc', 'llc', 'ltd', 'ltda', 'sa', 'sas', 'srl', 'sac', 'corp', 'corporation', 'co', 'company', 'cv', 'de', 'gmbh', 'lp', 'plc', 'limited', 'incorporated', 'sl']);

// Clave para detectar la misma empresa escrita distinto: sin tildes, signos ni sufijos legales (S.A. de C.V., Inc., LLC...).
export function normalizeName(name) {
  const t = strip(name).replace(/\./g, '').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  while (t.length > 1 && SUFFIXES.has(t[t.length - 1])) t.pop();
  return t.join(' ');
}

const COUNTRIES = {
  'united states': 'US', usa: 'US', 'united states of america': 'US', 'estados unidos': 'US', eeuu: 'US', 'ee uu': 'US',
  mexico: 'MX', brasil: 'BR', brazil: 'BR', colombia: 'CO', chile: 'CL', peru: 'PE', argentina: 'AR', ecuador: 'EC',
  guatemala: 'GT', canada: 'CA', spain: 'ES', espana: 'ES', 'costa rica': 'CR', panama: 'PA',
};

// Código de 2 letras a partir de un código o nombre (en/es/pt); también reconoce los nombres de los mercados configurados.
export function countryCode(value, markets = []) {
  const v = strip(value).trim().replace(/\./g, '');
  if (!v) return null;
  if (/^[a-z]{2}$/.test(v)) return v.toUpperCase();
  const fromMarkets = markets.find((m) => strip(m.name).trim() === v);
  return fromMarkets?.code ?? COUNTRIES[v] ?? null;
}

export const cleanDomain = (v) => {
  const d = String(v ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0];
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) ? d : null;
};

const digits = (s) => String(s ?? '').replace(/\D/g, '');
// Una partida de 8 o 10 dígitos entra si empieza por una de la lista (6203.42 → 62034211). Sin lista, todo entra.
export function inScope(hsCode, hsList) {
  if (!hsList?.length) return true;
  const d = digits(hsCode);
  if (!d) return true; // sin partida: se acepta pero queda advertido al normalizar
  return hsList.some((h) => d.startsWith(digits(h)));
}

// Convierte filas crudas (objetos por encabezado) al formato común. Nada se descarta en silencio:
// cada fila dudosa u omitida deja una advertencia con su número de fila (la fila 1 es el encabezado).
export function normalizeRows(rows, mapping, { markets = [], hsCodes = [], defaultCountry = null } = {}) {
  const records = [];
  const warnings = [];
  const warn = (row, reason) => warnings.push({ row, reason });
  const get = (r, f) => (mapping[f] ? String(r[mapping[f]] ?? '').trim() : '');
  const fallback = countryCode(defaultCountry, markets);

  rows.forEach((r, i) => {
    const row = i + 2;
    const companyName = get(r, 'company');
    if (!companyName) return warn(row, 'Omitida: sin nombre de empresa');
    const rawCountry = get(r, 'country');
    let country = rawCountry ? countryCode(rawCountry, markets) : null;
    if (!country) {
      if (!fallback) return warn(row, rawCountry ? 'Omitida: país no reconocido' : 'Omitida: sin país');
      if (rawCountry) warn(row, 'País no reconocido: se usó el país por defecto');
      country = fallback;
    }
    let units = parseNumber(get(r, 'units'), { integer: true });
    if (units === null || units <= 0) { warn(row, 'Unidades en cero o ausentes'); units = 0; }
    let valueUsd = parseNumber(get(r, 'valueUsd'));
    if (valueUsd === null || valueUsd <= 0) { if (mapping.valueUsd) warn(row, 'Valor ausente o en cero'); valueUsd = null; }
    const hsCode = get(r, 'hsCode') || null;
    if (!hsCode) { if (mapping.hsCode) warn(row, 'Sin partida arancelaria'); }
    else if (!inScope(hsCode, hsCodes)) warn(row, 'Partida fuera de la lista');
    const dateText = get(r, 'date');
    const period = dateText ? parseDate(dateText) : null;
    if (dateText && !period) warn(row, 'Fecha no reconocida');
    records.push({
      row, companyName, nameNorm: normalizeName(companyName), country, hsCode, units, valueUsd, period,
      domain: cleanDomain(get(r, 'domain')), origin: get(r, 'origin') || null, supplier: get(r, 'supplier') || null,
    });
  });
  return { records, warnings };
}

// Agrupa las advertencias por motivo: cuántas y en qué filas (las primeras 5) para no devolver miles de líneas.
export function summarizeWarnings(warnings) {
  const by = new Map();
  for (const w of warnings) {
    const e = by.get(w.reason) ?? { reason: w.reason, count: 0, rows: [] };
    e.count += 1;
    if (e.rows.length < 5) e.rows.push(w.row);
    by.set(w.reason, e);
  }
  return [...by.values()].sort((a, b) => b.count - a.count);
}

// Totales de UNA empresa a partir de sus filas. Solo cuentan las partidas de la lista del panel.
// El valor unitario usa solo las filas con unidades y valor, para que un valor faltante no lo falsee.
export function aggregate(records, config) {
  const scope = records.filter((r) => inScope(r.hsCode, config.hsCodes));
  const shipped = scope.filter((r) => r.units > 0);
  const priced = shipped.filter((r) => r.valueUsd > 0);
  const sum = (list, f) => list.reduce((t, r) => t + f(r), 0);
  const units = sum(shipped, (r) => r.units);
  const pricedUnits = sum(priced, (r) => r.units);
  const bySupplier = new Map();
  for (const r of shipped) if (r.supplier) bySupplier.set(r.supplier, (bySupplier.get(r.supplier) ?? 0) + r.units);
  const supplied = [...bySupplier.values()].reduce((t, u) => t + u, 0);
  return {
    units,
    totalValue: sum(scope, (r) => r.valueUsd ?? 0),
    unitValue: pricedUnits > 0 ? sum(priced, (r) => r.valueUsd) / pricedUnits : null,
    shipments: shipped.length,
    lastShipment: shipped.map((r) => r.period).filter(Boolean).sort().at(-1) ?? null,
    supplierCount: bySupplier.size,
    suppliers: [...bySupplier].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, u]) => ({ name, units: u, share: supplied ? +(u / supplied).toFixed(2) : 0 })),
    hsCodes: [...new Set(scope.map((r) => r.hsCode).filter(Boolean))],
  };
}

// Filtro del panel: unidades mínimas y rango de valor unitario. Si no hay valor unitario no se puede juzgar el rango: no descarta.
export function passesFilter(agg, config) {
  const f = config.customsFilter ?? {};
  if (agg.units <= 0) return false;
  if (f.minUnits != null && agg.units < f.minUnits) return false;
  if (agg.unitValue !== null) {
    if (f.minUnitValue != null && agg.unitValue < f.minUnitValue) return false;
    if (f.maxUnitValue != null && agg.unitValue > f.maxUnitValue) return false;
  }
  return true;
}

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const usd = (n) => `$${n.toFixed(2)}`;

// Puntaje 0-100 explicable: volumen 35, valor unitario 30, recurrencia 20, proveedores sustituibles 15.
export function scoreCompany(agg, config) {
  const reasons = [];
  const add = (factor, points, max, text) => reasons.push({ factor, points: Math.round(points), max, text });
  const moq = config.moq ?? config.customsFilter?.minUnits ?? 1;
  const fob = config.fobRange ?? {};

  if (agg.units <= 0) add('volumen', 0, 35, 'Ninguna partida de la lista tiene unidades');
  else if (agg.units < moq) add('volumen', 0, 35, `Importa ${Math.round(agg.units)} unidades, por debajo del pedido mínimo (${moq})`);
  else {
    const ratio = agg.units / moq;
    add('volumen', 35 * clamp(0.4 + 0.6 * Math.log10(ratio), 0, 1), 35, `Importa ${Math.round(agg.units)} unidades (${ratio.toFixed(1)}× el pedido mínimo)`);
  }

  if (agg.unitValue === null) add('valor unitario', 0, 30, 'Sin valor unitario: faltan valores en los registros');
  else {
    const v = agg.unitValue;
    const range = `FOB ${usd(fob.min)}–${usd(fob.max)}`;
    if (v >= fob.min && v <= fob.max) add('valor unitario', 30, 30, `Valor unitario aprox. ${usd(v)}, dentro del rango ${range}`);
    else if (v >= fob.min * 0.8 && v <= fob.max * 1.2) add('valor unitario', 15, 30, `Valor unitario aprox. ${usd(v)}, cerca del rango ${range}`);
    else add('valor unitario', 0, 30, `Valor unitario aprox. ${usd(v)}, fuera del rango ${range}`);
  }

  const s = agg.shipments;
  add('recurrencia', s >= 6 ? 20 : s >= 3 ? 12 : s === 2 ? 6 : s === 1 ? 2 : 0, 20, `${s} registro${s === 1 ? '' : 's'} de importación`);

  // Quien compra a varios proveedores cambia con más facilidad: es más fácil entrar.
  const n = agg.supplierCount;
  if (!n) add('proveedores', 7, 15, 'Sin proveedor registrado (puntaje neutro)');
  else add('proveedores', n >= 4 ? 15 : n >= 2 ? 10 : 4, 15, n === 1 ? 'Compra a un solo proveedor: más difícil de sustituir' : `Compra a ${n} proveedores: es más fácil entrar`);

  return { score: clamp(reasons.reduce((t, r) => t + r.points, 0), 0, 100), reasons };
}
