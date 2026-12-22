import test from 'node:test';
import assert from 'node:assert/strict';
import { checkEnv } from './env.js';

const good = { NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40), PGPASSWORD: 'una-clave-larga-y-unica-123', MAIL_ENC_KEY: 'a'.repeat(64), PUBLIC_BASE_URL: 'https://b2b.ejemplo.test', FRONTEND_ORIGIN: 'https://b2b.ejemplo.test', ANTHROPIC_API_KEY: 'k' };

test('entorno de producción correcto no da errores ni avisos', () => {
  assert.deepEqual(checkEnv(good), { errors: [], warnings: [] });
});

test('producción rechaza valores de ejemplo y direcciones locales', () => {
  const r = checkEnv({ ...good, JWT_SECRET: 'cambia-esto-por-algo-largo-de-32-chars', PGPASSWORD: 'cambia-esto', PUBLIC_BASE_URL: 'http://localhost:5173', FRONTEND_ORIGIN: 'http://localhost:5173' });
  assert.equal(r.errors.length, 5);
  assert.ok(r.errors.some((e) => /https/.test(e)));
});

test('clave de buzones inválida es error; ausente es aviso; en desarrollo se tolera lo local', () => {
  assert.match(checkEnv({ ...good, MAIL_ENC_KEY: 'corta' }).errors[0], /MAIL_ENC_KEY/);
  assert.equal(checkEnv({ ...good, MAIL_ENC_KEY: '' }).warnings.length, 1);
  const dev = checkEnv({ JWT_SECRET: 'x'.repeat(40) });
  assert.deepEqual(dev.errors, []);
  assert.equal(dev.warnings.length, 2);
  assert.equal(checkEnv({}).errors.length, 1); // sin JWT_SECRET nunca arranca
});
