import test from 'node:test';
import assert from 'node:assert/strict';
import { fillDays, funnel, pct, periodDays } from './metrics.js';

test('pct: un decimal y null sin base', () => {
  assert.equal(pct(1, 3), 33.3);
  assert.equal(pct(0, 5), 0);
  assert.equal(pct(3, 0), null);
});

test('embudo acumulado y conversión entre etapas', () => {
  const f = funnel({ nuevo: 50, calificado: 20, contactado: 20, respondio: 6, cotizando: 3, pedido_prueba: 1, cliente: 0, descartado: 40 });
  assert.deepEqual(f.map((x) => x.reached), [100, 50, 30, 10, 4, 1, 0]);
  assert.equal(f[0].pctOfPrev, null);
  assert.equal(f[3].pctOfPrev, 33.3); // 10 de 30 contactadas
  assert.equal(f[3].pctOfFirst, 10);
  assert.equal(f[6].pctOfPrev, 0);
  assert.equal(funnel({}).every((x) => x.reached === 0 && (x.pctOfFirst === null)), true);
});

test('serie diaria sin huecos', () => {
  const s = fillDays([{ day: '2026-06-02', n: 4 }], 3, '2026-06-03');
  assert.deepEqual(s, [{ day: '2026-06-01', n: 0 }, { day: '2026-06-02', n: 4 }, { day: '2026-06-03', n: 0 }]);
  assert.equal(fillDays([], 30, '2026-03-01').length, 30); // cruza febrero sin romperse
});

test('periodo solo de la lista blanca', () => {
  assert.equal(periodDays('7'), 7);
  assert.equal(periodDays('999'), 30);
  assert.equal(periodDays(undefined), 30);
});
