import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyLimit, dueAt, inWindow, localHHMM, pickMailbox } from './warmup.js';
import { encrypt, decrypt, loadKey } from './mailCrypto.js';

const W = { startPerDay: 5, stepPerDay: 5, maxPerDay: 40, daysPerStep: 3 };
const start = new Date('2026-01-01T00:00:00Z');
const at = (d) => new Date(start.getTime() + d * 86400000);

test('calentamiento: sube por escalones, topa en el máximo y respeta el tope manual', () => {
  const m = { warmupStartedAt: start };
  assert.deepEqual([0, 2, 3, 6, 30].map((d) => dailyLimit(m, W, at(d))), [5, 5, 10, 15, 40]);
  assert.equal(dailyLimit({ ...m, dailyLimit: 8 }, W, at(30)), 8);
  assert.equal(dailyLimit(m, W, at(-5)), 5); // reloj atrasado: no baja de la base
});

test('ventana horaria por zona', () => {
  const t = new Date('2026-03-10T15:30:00Z'); // 09:30 en Guatemala (UTC-6)
  assert.equal(localHHMM(t, 'America/Guatemala'), '09:30');
  const w = { windowStart: '08:00', windowEnd: '17:00' };
  assert.equal(inWindow(t, w, 'America/Guatemala'), true);
  assert.equal(inWindow(new Date('2026-03-10T23:30:00Z'), w, 'America/Guatemala'), false); // 17:30
  assert.equal(inWindow(new Date('2026-03-10T13:59:00Z'), w, 'America/Guatemala'), false); // 07:59
});

test('dueAt y pickMailbox', () => {
  const days = [0, 3, 7, 13];
  assert.equal(dueAt(start, 1, days).getTime(), start.getTime());
  assert.equal(dueAt(start, 3, days).getTime(), at(7).getTime());
  assert.equal(dueAt(start, 9, days).getTime(), at(13).getTime()); // más pasos que días: repite el último

  const now = new Date('2026-01-02T12:00:00Z');
  const boxes = [
    { id: 1, sentToday: 4, limit: 10, lastSentAt: null },
    { id: 2, sentToday: 1, limit: 10, lastSentAt: new Date(now - 10_000) }, // muy reciente
    { id: 3, sentToday: 10, limit: 10, lastSentAt: null },                   // sin cupo
    { id: 4, sentToday: 2, limit: 10, lastSentAt: new Date(now - 200_000) },
  ];
  assert.equal(pickMailbox(boxes, now, 90).id, 4);
  assert.equal(pickMailbox([boxes[1], boxes[2]], now, 90), null);
});

test('cifrado de contraseñas', () => {
  const key = loadKey('a'.repeat(64));
  const packed = encrypt('contraseña-ejemplo', key);
  assert.ok(!packed.includes('contraseña'));
  assert.equal(decrypt(packed, key), 'contraseña-ejemplo');
  assert.notEqual(encrypt('x', key), encrypt('x', key)); // IV distinto cada vez
  assert.throws(() => decrypt(packed, loadKey('b'.repeat(64))));
  assert.equal(loadKey('corta'), null);
  assert.equal(loadKey(undefined), null);
});
