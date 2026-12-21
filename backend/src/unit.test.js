import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLimiter } from './rateLimit.js';
import { validateNewUser, validatePassword } from './userRules.js';
import { requireRole } from './auth.js';

test('límite de intentos: bloquea al llegar al máximo y libera al pasar la ventana', () => {
  let t = 0;
  const l = createLimiter({ max: 3, windowMs: 1000, now: () => t });
  l.fail('a'); l.fail('a');
  assert.equal(l.blocked('a'), false);
  l.fail('a');
  assert.equal(l.blocked('a'), true);
  assert.equal(l.blocked('b'), false);
  t = 1500;
  assert.equal(l.blocked('a'), false);
  l.fail('a'); l.reset('a');
  assert.equal(l.blocked('a'), false);
});

test('validación de usuarios', () => {
  const ok = { username: 'ana.lopez', fullName: ' Ana ', password: 'clave-larga-123', role: 'comercial' };
  assert.deepEqual(validateNewUser(ok), { username: 'ana.lopez', fullName: 'Ana', role: 'comercial' });
  for (const patch of [{ username: 'A' }, { fullName: ' ' }, { role: 'root' }, { password: 'corta' }]) {
    assert.throws(() => validateNewUser({ ...ok, ...patch }), (e) => e.status === 400);
  }
  assert.throws(() => validatePassword('x'.repeat(73)), (e) => e.status === 400);
});

test('requireRole deja pasar solo a los roles dados', () => {
  const run = (role) => {
    let out = 'next';
    const res = { status: (c) => ({ json: () => { out = c; } }) };
    requireRole('admin', 'comercial')({ user: role && { role } }, res, () => {});
    return out;
  };
  const pass = (role) => { let called = false; requireRole('admin')({ user: { role } }, { status: () => ({ json: () => {} }) }, () => { called = true; }); return called; };
  assert.equal(pass('admin'), true);
  assert.equal(pass('lectura'), false);
  assert.equal(run(undefined), 403);
  assert.equal(run('lectura'), 403);
});
