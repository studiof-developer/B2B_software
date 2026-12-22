import test from 'node:test';
import assert from 'node:assert/strict';
import { cardValue, csvCell, daysSince, isStale, toCsv, validatePipelineConfig, weighted, withPipelineDefaults } from './pipeline.js';

test('valor de la tarjeta y ponderado (sin probabilidad no se inventa)', () => {
  assert.equal(cardValue({ openQuote: 5000, estimatedValue: 100 }), 5000);
  assert.equal(cardValue({ openQuote: 0, estimatedValue: 800 }), 800);
  assert.equal(weighted(1000, 25), 250);
  assert.equal(weighted(1000, null), null);
  assert.equal(weighted(1000, 0), 0);
});

test('desatendida solo si está abierta y pasó el plazo', () => {
  const now = new Date('2026-06-10T00:00:00Z');
  assert.equal(isStale('2026-06-01T00:00:00Z', now, 7, 'contactado'), true);
  assert.equal(isStale('2026-06-05T00:00:00Z', now, 7, 'contactado'), false);
  assert.equal(isStale('2026-01-01T00:00:00Z', now, 7, 'cliente'), false);
  assert.equal(daysSince('2026-06-07T12:00:00Z', now), 2);
  assert.equal(daysSince('2027-01-01T00:00:00Z', now), 0);
});

test('configuración del pipeline: valida y rellena', () => {
  assert.equal(withPipelineDefaults(undefined).staleDays, 7);
  assert.equal(withPipelineDefaults({ probabilities: { cotizando: 40 } }).probabilities.cotizando, 40);
  const ok = validatePipelineConfig({ staleDays: 5, lostReasons: [' Precio ', 'Precio', 'Otro'], probabilities: { cotizando: '40', nuevo: '' } });
  assert.deepEqual(ok.lostReasons, ['Precio', 'Otro']);
  assert.equal(ok.probabilities.cotizando, 40);
  assert.equal(ok.probabilities.nuevo, null);
  assert.throws(() => validatePipelineConfig({ staleDays: 0, lostReasons: ['x1'] }), /entre 1 y 90/);
  assert.throws(() => validatePipelineConfig({ staleDays: 5, lostReasons: [] }), /motivos/);
  assert.throws(() => validatePipelineConfig({ staleDays: 5, lostReasons: ['ok'], probabilities: { cliente: 150 } }), /Probabilidad/);
});

test('CSV: neutraliza fórmulas y entrecomilla', () => {
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvCell('+54 11'), "'+54 11");
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(12.5), '12.5');
  assert.equal(toCsv([{ label: 'N', get: (r) => r.n }], [{ n: '@x' }]), "N\r\n'@x");
});
