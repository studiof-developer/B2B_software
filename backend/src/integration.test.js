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

test('configuración: permisos, encendido bloqueado con faltantes y registro de cambios', { skip }, async () => {
  const adm = await call('/api/auth/login', { method: 'POST', body: { username: 'admin1', password: 'clave-de-prueba-1' } });
  const com = await call('/api/auth/login', { method: 'POST', body: { username: 'comer1', password: 'clave-de-prueba-1' } });
  // comer1 quedó bloqueado por la prueba anterior de límite de intentos: se limpia el límite por la vía normal (reinicio del módulo no es posible)
  const { byUser } = await import('./routes/auth.js');
  byUser.reset('comer1');
  const com2 = await call('/api/auth/login', { method: 'POST', body: { username: 'comer1', password: 'clave-de-prueba-1' } });

  assert.equal((await call('/api/status')).res.status, 401);
  assert.equal((await call('/api/status', { cookie: com2.cookie })).res.status, 200);
  assert.equal((await call('/api/config', { cookie: com2.cookie })).res.status, 403);
  assert.equal((await call('/api/enabled', { method: 'PUT', cookie: com2.cookie, body: { enabled: true } })).res.status, 403);

  // apagado por defecto y encender falla con la lista de faltantes
  const st = await call('/api/status', { cookie: adm.cookie });
  assert.deepEqual([st.json.enabled, st.json.ready, st.json.sending], [false, false, false]);
  const on = await call('/api/enabled', { method: 'PUT', cookie: adm.cookie, body: { enabled: true } });
  assert.equal(on.res.status, 409);
  assert.ok(on.json.missing.some((m) => m.path === 'paymentTerms'));

  // valores inválidos se rechazan y no se guardan
  const cfg = (await call('/api/config', { cookie: adm.cookie })).json;
  assert.equal(cfg.moq, 300);
  const badPut = await call('/api/config', { method: 'PUT', cookie: adm.cookie, body: { ...cfg, fobRange: { min: 50, max: 10, currency: 'USD' } } });
  assert.equal(badPut.res.status, 400);

  // completar → ya se puede encender; el cambio queda con antes y después
  const full = { ...cfg, paymentTerms: 'Pago de ejemplo', capacityPerWeek: 1000, leadTimes: { sampleDays: 7, productionDays: 30 }, sender: { physicalAddress: 'Dirección de ejemplo', companyName: 'Empresa de ejemplo' } };
  const put = await call('/api/config', { method: 'PUT', cookie: adm.cookie, body: full });
  assert.equal(put.res.status, 200);
  assert.equal(put.json.status.ready, true);
  const turnOn = await call('/api/enabled', { method: 'PUT', cookie: adm.cookie, body: { enabled: true } });
  assert.equal(turnOn.json.sending, true);

  // si después se vacía un obligatorio, el interruptor sigue encendido pero NO se envía
  await call('/api/config', { method: 'PUT', cookie: adm.cookie, body: { ...full, paymentTerms: null } });
  const after = await call('/api/status', { cookie: adm.cookie });
  assert.deepEqual([after.json.enabled, after.json.sending], [true, false]);

  assert.equal((await call('/api/enabled', { method: 'PUT', cookie: adm.cookie, body: { enabled: false } })).json.enabled, false);
  const { rows } = await pool.query("SELECT detail FROM audit_log WHERE action = 'config_modificada' ORDER BY id LIMIT 1");
  assert.equal(rows[0].detail.antes.paymentTerms, null);
  assert.equal(rows[0].detail.despues.paymentTerms, 'Pago de ejemplo');
  assert.equal((await pool.query("SELECT 1 FROM audit_log WHERE action = 'envio_encendido_apagado'")).rowCount, 2);
});
