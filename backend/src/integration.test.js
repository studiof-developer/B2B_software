// Necesita Postgres (PGHOST...). Sin PGHOST se omite. Usa solo datos inventados.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';

const skip = !process.env.PGHOST && 'sin PGHOST: se omiten las pruebas con base de datos';
process.env.JWT_SECRET = 'x'.repeat(40);

let pool, server, base;
const call = async (path, { method = 'GET', body, cookie } = {}) => {
  const res = await fetch(base + path, {
    method, headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
    body: body && JSON.stringify(body), redirect: 'manual',
  });
  return { res, json: await res.json().catch(() => null), cookie: res.headers.getSetCookie?.()[0]?.split(';')[0] };
};

before(async () => {
  if (skip) return;
  ({ pool } = await import('./db.js'));
  const { runMigrations } = await import('./migrate.js');
  const { createApp } = await import('./app.js');
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  await runMigrations();
  const hash = await bcrypt.hash('clave-de-prueba-1', 4);
  for (const [u, role] of [['admin1', 'admin'], ['comer1', 'comercial'], ['lect1', 'lectura']]) {
    await pool.query('INSERT INTO users (username, full_name, password_hash, role) VALUES ($1, $1, $2, $3)', [u, hash, role]);
  }
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server?.close(); await pool?.end(); });

test('migraciones: correr dos veces no falla ni duplica', { skip }, async () => {
  const { runMigrations } = await import('./migrate.js');
  await runMigrations();
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM schema_migrations');
  assert.equal(rows[0].n, 1);
});

test('login, sesión, cabeceras y roles', { skip }, async () => {
  assert.equal((await call('/api/users')).res.status, 401);
  const bad = await call('/api/auth/login', { method: 'POST', body: { username: 'admin1', password: 'mala' } });
  assert.equal(bad.res.status, 401);

  const lect = await call('/api/auth/login', { method: 'POST', body: { username: 'lect1', password: 'clave-de-prueba-1' } });
  assert.equal(lect.res.status, 200);
  assert.equal(lect.json.password_hash, undefined);
  assert.match(lect.res.headers.get('set-cookie'), /HttpOnly/i);
  assert.equal(lect.res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await call('/api/users', { cookie: lect.cookie })).res.status, 403);

  const adm = await call('/api/auth/login', { method: 'POST', body: { username: 'admin1', password: 'clave-de-prueba-1' } });
  const list = await call('/api/users', { cookie: adm.cookie });
  assert.equal(list.res.status, 200);
  assert.ok(!JSON.stringify(list.json).includes('password'));

  // crear, duplicar, no auto-bloquearse
  const mk = (username) => call('/api/users', { method: 'POST', cookie: adm.cookie, body: { username, fullName: 'Ejemplo', password: 'otra-clave-larga', role: 'comercial' } });
  assert.equal((await mk('nuevo1')).res.status, 201);
  assert.equal((await mk('nuevo1')).res.status, 400);
  const me = list.json.find((u) => u.username === 'admin1');
  assert.equal((await call(`/api/users/${me.id}`, { method: 'PATCH', cookie: adm.cookie, body: { active: false } })).res.status, 400);

  // desactivar a alguien corta su sesión abierta al instante
  const target = list.json.find((u) => u.username === 'lect1');
  await call(`/api/users/${target.id}`, { method: 'PATCH', cookie: adm.cookie, body: { active: false } });
  assert.equal((await call('/api/auth/me', { cookie: lect.cookie })).res.status, 401);

  const { rows } = await pool.query("SELECT 1 FROM audit_log WHERE action = 'usuario_creado'");
  assert.equal(rows.length, 1);
});

test('límite de intentos por usuario', { skip }, async () => {
  let last;
  for (let i = 0; i < 7; i++) last = await call('/api/auth/login', { method: 'POST', body: { username: 'comer1', password: 'mala' } });
  assert.equal(last.res.status, 429);
  // ni con la clave correcta entra mientras está bloqueado
  const ok = await call('/api/auth/login', { method: 'POST', body: { username: 'comer1', password: 'clave-de-prueba-1' } });
  assert.equal(ok.res.status, 429);
});
