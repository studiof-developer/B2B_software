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
  const { readdirSync } = await import('fs');
  assert.equal(rows[0].n, readdirSync(new URL('../migrations', import.meta.url)).filter((f) => f.endsWith('.sql')).length);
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

// --- Fase 3: importadores (CSV inventado) ---
const send = async (path, cookie, fields, { file, name = 'aduana.csv', method = 'POST' } = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  if (file !== undefined) fd.append('file', new Blob([file]), name);
  const res = await fetch(base + path, { method, headers: { Cookie: cookie }, body: fd });
  return { res, json: await res.json().catch(() => null) };
};
const CSV1 = [
  'Consignee;Country;HS Code;Shipper;Quantity;Value USD;Date',
  'Acme Moda Inc.;United States;6203.42.40;Fabrica Uno;1.000;20.000,00;10/01/2025',
  'ACME MODA, INC;US;6203.42;Fabrica Dos;800;17000;2025-02-15',
  'Beta Jeans S.A. de C.V.;México;6204.62;Fabrica Uno;500;;2025-03-01',
  'Mini Tienda LLC;US;6203.42;Fabrica Uno;50;1000;2025-03-02',
  'Camisetas Ejemplo;US;6109.10;Fabrica Tres;9000;20000;2025-03-03',
  ';US;6203.42;X;10;100;2025-03-04',
].join('\n');
const MAP = { company: 'Consignee', country: 'Country', hsCode: 'HS Code', supplier: 'Shipper', units: 'Quantity', valueUsd: 'Value USD', date: 'Date', origin: null, domain: null };

test('importadores: vista previa, importación, duplicados, filtros, descarte y deshacer', { skip }, async () => {
  const adm = (await call('/api/auth/login', { method: 'POST', body: { username: 'admin1', password: 'clave-de-prueba-1' } })).cookie;
  await call('/api/users', { method: 'POST', cookie: adm, body: { username: 'lectura2', fullName: 'Lectura', password: 'otra-clave-larga', role: 'lectura' } });
  const lect = (await call('/api/auth/login', { method: 'POST', body: { username: 'lectura2', password: 'otra-clave-larga' } })).cookie;

  assert.equal((await send('/api/imports/preview', lect, { source: 'veritrade' }, { file: CSV1 })).res.status, 403);
  assert.equal((await call('/api/companies', { cookie: lect })).res.status, 403);
  assert.equal((await send('/api/imports/preview', adm, { source: 'veritrade' }, { file: CSV1, name: 'a.xlsx' })).res.status, 400);

  const prev = await send('/api/imports/preview', adm, { source: 'veritrade' }, { file: CSV1 });
  assert.equal(prev.res.status, 200);
  assert.equal(prev.json.total, 6);
  assert.equal(prev.json.mapping.company, 'Consignee');
  assert.equal((await call('/api/companies', { cookie: adm })).json.total, 0); // la vista previa no guarda nada

  assert.equal((await send('/api/imports', adm, { source: 'veritrade', mapping: JSON.stringify({ ...MAP, company: 'Nada' }) }, { file: CSV1 })).res.status, 400);
  const imp = await send('/api/imports', adm, { source: 'veritrade', mapping: JSON.stringify(MAP) }, { file: CSV1 });
  assert.equal(imp.res.status, 201);
  assert.equal(imp.json.rowsTotal, 6);
  assert.equal(imp.json.rowsOk, 5);
  assert.ok(imp.json.warnings.some((w) => w.reason === 'Omitida: sin nombre de empresa'));
  assert.ok(imp.json.warnings.some((w) => w.reason === 'Partida fuera de la lista'));
  assert.equal(imp.json.companies, 4); // Acme y ACME, INC son la misma empresa

  assert.equal((await send('/api/imports', adm, { source: 'veritrade', mapping: JSON.stringify(MAP) }, { file: CSV1 })).res.status, 409); // mismo archivo

  const all = (await call('/api/companies?sort=name', { cookie: adm })).json;
  assert.equal(all.total, 4);
  const acme = all.items.find((c) => c.name.startsWith('Acme'));
  assert.equal(acme.totalUnits, 1800);
  assert.equal(acme.shipments, 2);
  assert.equal(acme.passesFilter, true);
  assert.ok(acme.score > 50 && acme.reasons.length === 4);
  assert.match(acme.reasons[0].text, /1800 unidades/);
  const camisetas = all.items.find((c) => c.name === 'Camisetas Ejemplo');
  assert.equal(camisetas.totalUnits, 0); // su única partida está fuera de la lista: no cuenta, pero tampoco desaparece
  assert.equal(camisetas.passesFilter, false);

  const passing = (await call('/api/companies?passes=1&country=US', { cookie: adm })).json;
  assert.deepEqual(passing.items.map((c) => c.name), ['Acme Moda Inc.']);
  assert.equal((await call('/api/companies?minScore=abc', { cookie: adm })).res.status, 400);
  assert.equal((await call('/api/companies?pageSize=2&page=2&sort=name', { cookie: adm })).json.items.length, 2);

  // mapeo guardado por fuente
  const again = await send('/api/imports/preview', adm, { source: 'veritrade' }, { file: CSV1 });
  assert.equal(again.json.fromSaved, true);

  // otro archivo con la misma empresa: no duplica la empresa y suma volumen
  const CSV2 = 'Consignee;Country;HS Code;Shipper;Quantity;Value USD;Date\nAcme Moda Incorporated;US;62034210;Fabrica Uno;200;4400;2025-04-01';
  assert.equal((await send('/api/imports', adm, { source: 'veritrade', mapping: JSON.stringify(MAP) }, { file: CSV2, name: 'b.csv' })).res.status, 201);
  const after = (await call('/api/companies?q=acme', { cookie: adm })).json;
  assert.equal(after.total, 1);
  assert.equal(after.items[0].totalUnits, 2000);

  // descartar exige motivo; reabrir lo limpia
  assert.equal((await call(`/api/companies/${acme.id}`, { method: 'PATCH', cookie: adm, body: { stage: 'descartado' } })).res.status, 400);
  const disc = await call(`/api/companies/${acme.id}`, { method: 'PATCH', cookie: adm, body: { stage: 'descartado', discardReason: 'Ya trabaja con proveedor exclusivo' } });
  assert.equal(disc.json.discardReason, 'Ya trabaja con proveedor exclusivo');
  assert.equal((await call('/api/companies?q=acme', { cookie: adm })).json.total, 0); // los descartados no salen por defecto
  assert.equal((await call('/api/companies?q=acme&includeDiscarded=1', { cookie: adm })).json.total, 1);
  assert.equal((await call(`/api/companies/${acme.id}`, { method: 'PATCH', cookie: adm, body: { stage: 'calificado' } })).json.discardReason, null);

  // cambiar la configuración recalcula: pedido mínimo enorme → Acme ya no pasa el filtro
  const cfg = (await call('/api/config', { cookie: adm })).json;
  await call('/api/config', { method: 'PUT', cookie: adm, body: { ...cfg, customsFilter: { ...cfg.customsFilter, minUnits: 5000 } } });
  assert.equal((await call('/api/companies?q=acme', { cookie: adm })).json.items[0].passesFilter, false);
  await call('/api/config', { method: 'PUT', cookie: adm, body: cfg });

  // deshacer el lote 2 devuelve el volumen; solo admin
  const batches = (await call('/api/imports', { cookie: adm })).json;
  assert.equal(batches.length, 2);
  assert.equal((await call(`/api/imports/${batches[0].id}`, { method: 'DELETE', cookie: adm })).res.status, 200);
  assert.equal((await call('/api/companies?q=acme', { cookie: adm })).json.items[0].totalUnits, 1800);
  assert.ok((await pool.query("SELECT 1 FROM audit_log WHERE action = 'importacion_aduana'")).rowCount >= 2);
});

// --- Fase 4: contactos (datos inventados, DNS simulado) ---
test('contactos: revisión previa, importación, filtros, exportación y supresión', { skip }, async () => {
  const { dnsClient } = await import('./emailCheck.js');
  const gone = Object.assign(new Error('x'), { code: 'ENOTFOUND' });
  dnsClient.resolveMx = async (d) => { if (d === 'sinmx.test') throw gone; return [{ exchange: `mx.${d}` }]; };
  dnsClient.resolve4 = async () => { throw gone; };

  const adm = (await call('/api/auth/login', { method: 'POST', body: { username: 'admin1', password: 'clave-de-prueba-1' } })).cookie;
  const lect = (await call('/api/auth/login', { method: 'POST', body: { username: 'lectura2', password: 'otra-clave-larga' } })).cookie;
  await pool.query("INSERT INTO companies (name, name_norm, country) VALUES ('Zeta Textil S.A.', 'zeta textil', 'MX') ON CONFLICT DO NOTHING");
  await pool.query("INSERT INTO suppressions (email, reason) VALUES ('baja@zeta-textil.test', 'pidió la baja')");

  const CSV = [
    'First Name,Last Name,Title,Company,Email,Person Linkedin Url,Website,Country',
    'Ana,Lopez,Buyer,Zeta Textil,ana@zeta-textil.test,https://linkedin.com/in/ejemplo,https://www.zeta-textil.test,Mexico',
    'Luis,Perez,Director de Compras,Zeta Textil,luis@zeta-textil.test,,,México',
    'Maria,Gomez,Buyer,Zeta Textil,maria@gmail.com,,,Mexico',
    'Pedro,Ruiz,Sourcing Manager,Zeta Textil,pedro@hotmail.com,,,Mexico',
    'Rosa,Diaz,Recursos Humanos,Zeta Textil,rosa@zeta-textil.test,,,Mexico',
    'Ana,Repetida,Buyer,Zeta Textil,ANA@zeta-textil.test,,,Mexico',
    'Baja,Persona,Buyer,Zeta Textil,baja@zeta-textil.test,,,Mexico',
    'Sin,Mx,Buyer,Otra,roto@sinmx.test,,,Mexico',
    'Juan,Typo,Buyer,Otra,juan@gmial.com,,,Mexico',
  ].join('\n');
  const fields = (extra = {}) => ({ legalBasis: 'interes_legitimo', source: 'apollo', ...extra });

  assert.equal((await send('/api/contacts/check', lect, {}, { file: CSV })).res.status, 403);
  assert.equal((await send('/api/contacts/check', adm, {}, { file: 'a,b\n1,2' })).res.status, 400); // sin columna de correo

  const chk = await send('/api/contacts/check', adm, {}, { file: CSV });
  assert.equal(chk.res.status, 200);
  assert.deepEqual([chk.json.summary.total, chk.json.summary.accepted, chk.json.summary.excluded], [9, 3, 6]);
  assert.equal(chk.json.summary.byReason['Correo personal'], 2);
  assert.equal(chk.json.rows[0].status, 'exclude'); // los excluidos van primero
  assert.equal(chk.json.rows.find((r) => r.email === 'maria@gmail.com').personalOnly, true);
  assert.equal((await call('/api/contacts', { cookie: adm })).json.total, 0); // revisar no guarda nada

  assert.equal((await send('/api/contacts/import', adm, { source: 'apollo' }, { file: CSV })).res.status, 400); // falta base legal
  const imp = await send('/api/contacts/import', adm, fields({ allowPersonal: JSON.stringify(['pedro@hotmail.com']) }), { file: CSV });
  assert.equal(imp.res.status, 201);
  assert.equal(imp.json.imported, 4);
  assert.equal((await send('/api/contacts/import', adm, fields({ allowPersonal: JSON.stringify(['pedro@hotmail.com']) }), { file: CSV })).res.status, 409);

  const all = (await call('/api/contacts', { cookie: adm })).json;
  assert.equal(all.total, 4);
  const ana = all.items.find((c) => c.email === 'ana@zeta-textil.test');
  assert.deepEqual([ana.companyName, ana.isPurchasing, ana.language, ana.legalBasis, ana.source, ana.emailStatus], ['Zeta Textil S.A.', true, 'es', 'interes_legitimo', 'apollo', 'revisado']);
  const rosa = (await call('/api/contacts?purchasing=0', { cookie: adm })).json;
  assert.deepEqual(rosa.items.map((c) => c.email), ['rosa@zeta-textil.test']);
  assert.equal((await call('/api/contacts?q=PEDRO', { cookie: adm })).json.total, 1);
  assert.equal((await call('/api/contacts?noCompany=1', { cookie: adm })).json.total, 0);

  assert.equal((await call(`/api/contacts/${ana.id}`, { method: 'PATCH', cookie: adm, body: { language: 'xx' } })).res.status, 400);
  assert.equal((await call(`/api/contacts/${ana.id}`, { method: 'PATCH', cookie: adm, body: { language: 'pt', title: 'Head of Product' } })).json.language, 'pt');

  // derecho de acceso: todo lo guardado de la persona
  const exp = await call(`/api/contacts/${ana.id}/export`, { cookie: adm });
  assert.match(exp.res.headers.get('content-disposition'), /attachment/);
  assert.equal(exp.json.contact.email, 'ana@zeta-textil.test');
  assert.equal(exp.json.importBatch.source, 'apollo');

  // derecho de supresión: se borra y su correo queda bloqueado para que no vuelva a cargarse
  const del = await call(`/api/contacts/${ana.id}`, { method: 'DELETE', cookie: adm });
  assert.equal(del.json.blocked, true);
  assert.equal((await call('/api/contacts', { cookie: adm })).json.total, 3);
  assert.equal((await call(`/api/contacts/${ana.id}/export`, { cookie: adm })).res.status, 404);
  const again = await send('/api/contacts/check', adm, {}, { file: CSV });
  assert.ok(again.json.rows.find((r) => r.email === 'ana@zeta-textil.test' && r.reasons.some((x) => x.code === 'baja')));
  const { rows: [log] } = await pool.query("SELECT detail FROM audit_log WHERE action = 'contacto_eliminado'");
  assert.ok(!JSON.stringify(log.detail).includes('ana@')); // el registro no guarda el correo
});
