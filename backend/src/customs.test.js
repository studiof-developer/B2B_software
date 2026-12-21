// Todas las filas son inventadas (datos de ejemplo).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG } from './config.js';
import {
  aggregate, countryCode, decodeCsv, detectDelimiter, normalizeName, normalizeRows, parseDate, parseNumber,
  passesFilter, scoreCompany, suggestMapping, summarizeWarnings, validateMapping,
} from './customs.js';

const config = { ...DEFAULT_CONFIG, moq: 300, fobRange: { min: 18, max: 30, currency: 'USD' } };
const headers = ['Consignee', 'Country', 'HS Code', 'Shipper', 'Quantity', 'Value USD', 'Date', 'Website'];
const mapping = suggestMapping(headers);
const row = (o) => ({ Consignee: 'Acme Moda Inc.', Country: 'United States', 'HS Code': '6203.42.40', Shipper: 'Fabrica Uno', Quantity: '1000', 'Value USD': '20000', Date: '2025-03-10', Website: '', ...o });

test('suggestMapping reconoce encabezados en en/es y no repite columnas', () => {
  assert.equal(mapping.company, 'Consignee');
  assert.equal(mapping.units, 'Quantity');
  assert.equal(mapping.valueUsd, 'Value USD');
  const es = suggestMapping(['Importador', 'País', 'Partida', 'Proveedor', 'Cantidad', 'Valor FOB USD', 'Fecha']);
  assert.deepEqual([es.company, es.country, es.hsCode, es.supplier, es.units, es.valueUsd, es.date], ['Importador', 'País', 'Partida', 'Proveedor', 'Cantidad', 'Valor FOB USD', 'Fecha']);
  assert.equal(es.origin, null);
});

test('validateMapping exige empresa, unidades y país (o país por defecto)', () => {
  assert.throws(() => validateMapping({ ...mapping, company: null }, headers), /empresa/);
  assert.throws(() => validateMapping({ ...mapping, units: 'Nada' }, headers), /no existe/);
  assert.throws(() => validateMapping({ ...mapping, country: null }, headers), /país/);
  assert.equal(validateMapping({ ...mapping, country: null }, headers, { defaultCountry: 'US' }).country, null);
});

test('parseNumber: formatos de miles y decimales', () => {
  assert.equal(parseNumber('1,234.56'), 1234.56);
  assert.equal(parseNumber('1.234,56'), 1234.56);
  assert.equal(parseNumber('$ 12,500'), 12500);
  assert.equal(parseNumber('1.234.567'), 1234567);
  assert.equal(parseNumber('12.500', { integer: true }), 12500);
  assert.equal(parseNumber('12.5'), 12.5);
  assert.equal(parseNumber('abc'), null);
  assert.equal(parseNumber(''), null);
});

test('parseDate: ISO, mes y día primero; rechaza fechas imposibles', () => {
  assert.equal(parseDate('2025-03-10T00:00:00'), '2025-03-10');
  assert.equal(parseDate('2025-03'), '2025-03-01');
  assert.equal(parseDate('10/03/2025'), '2025-03-10');
  assert.equal(parseDate('31/02/2025'), null);
  assert.equal(parseDate('ayer'), null);
});

test('normalizeName junta variantes de la misma empresa', () => {
  assert.equal(normalizeName('ACME Moda, Inc.'), 'acme moda');
  assert.equal(normalizeName('Acme Moda S.A. de C.V.'), 'acme moda');
  assert.equal(normalizeName('Acmé  Moda LLC'), 'acme moda');
  assert.equal(normalizeName('LLC'), 'llc');
});

test('countryCode: códigos, nombres en tres idiomas y mercados del panel', () => {
  assert.equal(countryCode('us'), 'US');
  assert.equal(countryCode('Estados Unidos'), 'US');
  assert.equal(countryCode('México'), 'MX');
  assert.equal(countryCode('Brazil'), 'BR');
  assert.equal(countryCode('Atlantis'), null);
  assert.equal(countryCode('Francia', [{ code: 'FR', name: 'Francia' }]), 'FR');
});

test('detectDelimiter y decodeCsv', () => {
  assert.equal(detectDelimiter('a;b;c\n1;2;3'), ';');
  assert.equal(detectDelimiter('a,b,c'), ',');
  assert.equal(decodeCsv(Buffer.from('Peña', 'latin1')), 'Peña');
  assert.equal(decodeCsv(Buffer.from('Peña', 'utf8')), 'Peña');
});

test('normalizeRows: normaliza y avisa de filas dudosas sin descartarlas en silencio', () => {
  const rows = [
    row({}),
    row({ Consignee: '' }),                         // omitida
    row({ Quantity: '0' }),                         // unidades en cero
    row({ 'Value USD': '' }),                       // valor ausente
    row({ 'HS Code': '6109.10' }),                  // partida fuera de la lista
    row({ Country: 'Atlantis' }),                   // país no reconocido, sin respaldo → omitida
    row({ Date: '99/99/2025' }),                    // fecha rara
    row({ Website: 'https://www.acmemoda.com/tienda' }),
  ];
  const { records, warnings } = normalizeRows(rows, mapping, { hsCodes: config.hsCodes });
  assert.equal(records.length, 6);
  assert.deepEqual(records[0], { row: 2, companyName: 'Acme Moda Inc.', nameNorm: 'acme moda', country: 'US', hsCode: '6203.42.40', units: 1000, valueUsd: 20000, period: '2025-03-10', domain: null, origin: null, supplier: 'Fabrica Uno' });
  assert.equal(records.at(-1).domain, 'acmemoda.com');
  const reasons = warnings.map((w) => `${w.row}:${w.reason}`);
  assert.deepEqual(reasons, ['3:Omitida: sin nombre de empresa', '4:Unidades en cero o ausentes', '5:Valor ausente o en cero', '6:Partida fuera de la lista', '7:Omitida: país no reconocido', '8:Fecha no reconocida']);
  const { records: withDefault, warnings: w2 } = normalizeRows([row({ Country: 'Atlantis' })], mapping, { defaultCountry: 'MX' });
  assert.equal(withDefault[0].country, 'MX');
  assert.equal(w2[0].reason, 'País no reconocido: se usó el país por defecto');
});

test('summarizeWarnings agrupa por motivo y limita las filas de ejemplo', () => {
  const w = Array.from({ length: 8 }, (_, i) => ({ row: i + 2, reason: 'A' })).concat([{ row: 99, reason: 'B' }]);
  assert.deepEqual(summarizeWarnings(w), [{ reason: 'A', count: 8, rows: [2, 3, 4, 5, 6] }, { reason: 'B', count: 1, rows: [99] }]);
});

const recs = (list) => list.map(([units, valueUsd, supplier, period, hsCode = '6203.42']) => ({ units, valueUsd, supplier, period, hsCode }));

test('aggregate: totales, valor unitario ponderado y proveedores; ignora partidas fuera de lista', () => {
  const a = aggregate(recs([[1000, 20000, 'Uno', '2025-01-10'], [500, 11000, 'Dos', '2025-03-10'], [200, null, 'Uno', '2025-02-01'], [9999, 1, 'Fuera', '2025-04-01', '6109.10']]), config);
  assert.equal(a.units, 1700);
  assert.equal(a.unitValue, 31000 / 1500); // la fila sin valor no entra al promedio
  assert.equal(a.shipments, 3);
  assert.equal(a.lastShipment, '2025-03-10');
  assert.equal(a.supplierCount, 2);
  assert.deepEqual(a.suppliers[0], { name: 'Uno', units: 1200, share: 0.71 });
});

test('passesFilter: unidades y rango de valor unitario; sin valor unitario no se descarta por rango', () => {
  const agg = { units: 500, unitValue: 20 };
  assert.equal(passesFilter(agg, config), true);
  assert.equal(passesFilter({ ...agg, units: 100 }, config), false);
  assert.equal(passesFilter(agg, { ...config, customsFilter: { minUnits: 300, minUnitValue: 25, maxUnitValue: null } }), false);
  assert.equal(passesFilter({ units: 500, unitValue: null }, { ...config, customsFilter: { minUnits: 300, minUnitValue: 25, maxUnitValue: 40 } }), true);
  assert.equal(passesFilter({ units: 0, unitValue: null }, { ...config, customsFilter: {} }), false);
});

test('scoreCompany: puntaje explicable que suma sus razones', () => {
  const good = scoreCompany({ units: 3000, unitValue: 22, shipments: 7, supplierCount: 4 }, config);
  assert.equal(good.score, 100);
  assert.equal(good.reasons.reduce((t, r) => t + r.points, 0), good.score);
  assert.match(good.reasons[0].text, /3000 unidades \(10\.0× el pedido mínimo\)/);

  const weak = scoreCompany({ units: 100, unitValue: 60, shipments: 1, supplierCount: 1 }, config);
  assert.deepEqual(weak.reasons.map((r) => r.points), [0, 0, 2, 4]);
  assert.match(weak.reasons[0].text, /por debajo del pedido mínimo/);
  assert.match(weak.reasons[1].text, /fuera del rango/);

  const near = scoreCompany({ units: 300, unitValue: 16, shipments: 3, supplierCount: 0 }, config);
  assert.deepEqual(near.reasons.map((r) => r.points), [14, 15, 12, 7]);
  assert.equal(scoreCompany({ units: 300, unitValue: null, shipments: 3, supplierCount: 2 }, config).reasons[1].points, 0);
});
