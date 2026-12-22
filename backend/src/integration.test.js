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

test('secuencias y primeras líneas: plantillas, vista previa bloqueada si falta algo, IA con aprobación humana', { skip }, async () => {
  delete process.env.ANTHROPIC_API_KEY;
  const { aiClient } = await import('./ai.js');
  const adm = (await call('/api/auth/login', { method: 'POST', body: { username: 'admin1', password: 'clave-de-prueba-1' } })).cookie;
  const lect = (await call('/api/auth/login', { method: 'POST', body: { username: 'lectura2', password: 'otra-clave-larga' } })).cookie;

  const dash = await call('/api/dashboard', { cookie: lect }); // el tablero lo ve cualquier rol, solo con agregados
  assert.equal(dash.res.status, 200);
  assert.equal(typeof dash.json.companies.total, 'number');
  assert.equal((await call('/api/dashboard')).res.status, 401);
  assert.equal((await call('/api/sequences', { cookie: lect })).res.status, 403);
  assert.equal((await call('/api/first-lines', { cookie: lect })).res.status, 403);
  assert.ok((await call('/api/sequences/variables', { cookie: adm })).json.firstLine);

  const mk = await call('/api/sequences', { method: 'POST', cookie: adm, body: { name: 'Primer contacto' } });
  assert.equal(mk.res.status, 201);
  assert.equal((await call('/api/sequences', { method: 'POST', cookie: adm, body: { name: 'Primer contacto' } })).res.status, 400);
  const seqId = mk.json.id;
  const step = (extra) => ({ step: 1, language: 'es', subject: 'Para {{company}}', body: '{{firstLine}}\nMOQ {{moq}}, pago {{paymentTerms}}. {{senderName}}', ...extra });
  const put = (steps) => call(`/api/sequences/${seqId}`, { method: 'PUT', cookie: adm, body: { name: 'Primer contacto', steps } });
  assert.equal((await put([step({ body: 'Hola {{nombre}}' })])).res.status, 400);
  assert.equal((await put([step({ body: 'Arancel 0 % para ti' })])).res.status, 400);
  assert.equal((await put([step(), step({ language: 'en' })])).res.status, 200);
  const listed = (await call('/api/sequences', { cookie: adm })).json.find((s) => s.id === seqId);
  assert.deepEqual(listed.steps.map((s) => s.language), ['en', 'es']);

  const luis = (await call('/api/contacts?q=luis', { cookie: adm })).json.items[0];
  const rosa = (await call('/api/contacts?q=rosa', { cookie: adm })).json.items[0];
  const preview = (body = {}) => call(`/api/sequences/${seqId}/preview`, { method: 'POST', cookie: adm, body: { contactId: luis.id, step: 1, ...body } });

  // configuración completa, para aislar lo que queremos probar
  const cfg = (await call('/api/config', { cookie: adm })).json;
  const full = { ...cfg, paymentTerms: '30% anticipo', capacityPerWeek: 2000, leadTimes: { sampleDays: 10, productionDays: 30 }, sender: { companyName: 'Fabrica Ejemplo', physicalAddress: 'Calle Falsa 123' } };
  assert.equal((await call('/api/config', { method: 'PUT', cookie: adm, body: full })).res.status, 200);

  let p = (await preview()).json;
  assert.equal(p.ready, false); // aún no hay primera línea
  assert.deepEqual(p.missing.map((m) => m.name), ['firstLine']);
  assert.match(p.subject, /Para Zeta Textil/);
  assert.match(p.body, /Calle Falsa 123/);
  assert.equal((await preview({ step: 9 })).res.status, 404);

  // IA apagada sin clave: la función queda apagada, no rota
  aiClient.current = null;
  assert.equal((await call('/api/first-lines/status', { cookie: adm })).json.aiEnabled, false);
  assert.equal((await call('/api/first-lines/generate', { method: 'POST', cookie: adm, body: { contactIds: [luis.id] } })).res.status, 503);

  // con cliente falso: genera borradores, nunca manda el correo a la IA
  const seen = [];
  aiClient.current = { messages: { create: async (req) => {
    seen.push(JSON.stringify(req));
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: req.messages[0].content.includes('Gerente') ? 'NINGUNA' : 'Vi que Zeta Textil importa drill con regularidad.' }] };
  } } };
  const gen = async (ids) => (await call('/api/first-lines/generate', { method: 'POST', cookie: adm, body: { contactIds: ids } })).json;
  assert.equal((await call('/api/first-lines/generate', { method: 'POST', cookie: adm, body: { contactIds: [] } })).res.status, 400);
  const g1 = await gen([luis.id, rosa.id]);
  assert.equal(g1.generated + g1.failed.length, 2);
  assert.ok(!seen.join('').includes('@')); // ni un correo viajó a la IA
  assert.equal((await call('/api/first-lines/generate', { method: 'POST', cookie: lect, body: { contactIds: [luis.id] } })).res.status, 403);

  const text = 'Vi que Zeta Textil importa pantalón drill con regularidad.';
  const edit = (approve, t = text) => call(`/api/first-lines/${luis.id}`, { method: 'PUT', cookie: adm, body: { text: t, approve } });
  assert.equal((await edit(false, 'corta')).res.status, 400);
  assert.equal((await edit(false, 'Con arancel 0 % ahorran mucho en cada pedido.')).res.status, 400);
  assert.equal((await edit(false)).res.status, 200);
  p = (await preview()).json;
  assert.deepEqual([p.firstLineDraft, p.ready], [true, false]); // borrador: se ve, pero no está lista
  assert.match(p.body, /Vi que Zeta Textil/);

  assert.equal((await edit(true)).res.status, 200);
  p = (await preview()).json;
  assert.deepEqual([p.firstLineDraft, p.ready], [false, true]);
  assert.match(p.body, /MOQ 300, pago 30% anticipo/);

  // regenerar no pisa una aprobada
  seen.length = 0;
  const g2 = await gen([luis.id]);
  assert.deepEqual([g2.generated, g2.skipped], [0, 1]);
  assert.equal(seen.length, 0);
  assert.equal((await call('/api/first-lines?status=aprobada', { cookie: adm })).json.length, 1);

  // dato comercial faltante bloquea la vista previa lista
  await call('/api/config', { method: 'PUT', cookie: adm, body: { ...full, paymentTerms: null } });
  p = (await preview()).json;
  assert.equal(p.ready, false);
  assert.ok(p.missing.some((m) => m.name === 'paymentTerms'));
  await call('/api/config', { method: 'PUT', cookie: adm, body: cfg });

  // al eliminar a la persona, su línea se va con ella; y la secuencia se puede borrar
  await call(`/api/contacts/${luis.id}`, { method: 'DELETE', cookie: adm });
  assert.equal((await pool.query('SELECT 1 FROM first_lines WHERE contact_id = $1', [luis.id])).rowCount, 0);
  assert.equal((await call(`/api/sequences/${seqId}`, { method: 'DELETE', cookie: adm })).res.status, 200);
  aiClient.current = null;
});

test('envíos: buzones cifrados, inscripción, motor de envío con sus bloqueos, bajas por enlace', { skip }, async () => {
  process.env.MAIL_ENC_KEY = 'c'.repeat(64);
  const { runTick } = await import('./sender.js');
  const { loadKey, decrypt } = await import('./mailCrypto.js');
  const login = async (u, p) => (await call('/api/auth/login', { method: 'POST', body: { username: u, password: p } })).cookie;
  const adm = await login('admin1', 'clave-de-prueba-1');
  const com = await login('comer1', 'clave-de-prueba-1');
  const lect = await login('lectura2', 'otra-clave-larga');
  // mañana a las 15:00 UTC (09:00 en Guatemala): las inscripciones nacen "ahora" en la base, así que el reloj simulado va después
  const T0 = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + 1, 15, 0, 0));
  const mins = (n) => new Date(T0.getTime() + n * 60000);
  const sent = []; let failWith = null;
  const transportFor = () => ({ sendMail: async (m) => { if (failWith) throw new Error(failWith); sent.push(m); return { messageId: `<id${sent.length}@test>` }; } });
  const tick = (now) => runTick({ now, transportFor, tz: 'America/Guatemala', base: 'http://app.test' });

  // buzones: solo admin, contraseña cifrada y jamás devuelta
  const box = { email: 'ventas@fabrica-ejemplo.test', displayName: 'Luis de Fabrica Ejemplo', smtpHost: 'smtp.fabrica-ejemplo.test', smtpPort: 465, smtpSecure: true, smtpUser: 'ventas@fabrica-ejemplo.test', password: 'secreto-de-ejemplo-123' };
  const mkBox = (cookie, body) => call('/api/mailboxes', { method: 'POST', cookie, body });
  assert.equal((await mkBox(com, box)).res.status, 403);
  assert.equal((await mkBox(adm, { ...box, smtpHost: 'x y' })).res.status, 400);
  assert.equal((await mkBox(adm, { ...box, password: '' })).res.status, 400);
  const created = await mkBox(adm, box);
  assert.equal(created.res.status, 201);
  assert.equal((await mkBox(adm, box)).res.status, 400); // duplicado
  const boxId = created.json.id;
  const listed = await call('/api/mailboxes', { cookie: adm });
  assert.ok(!JSON.stringify(listed.json).includes('secreto'));
  assert.equal(listed.json[0].active, false); // nace apagado
  assert.equal(listed.json[0].limitToday, 5); // calentamiento: arranca en 5
  const { rows: [raw] } = await pool.query('SELECT smtp_pass_enc FROM mailboxes WHERE id = $1', [boxId]);
  assert.ok(!raw.smtp_pass_enc.includes('secreto'));
  assert.equal(decrypt(raw.smtp_pass_enc, loadKey()), 'secreto-de-ejemplo-123');
  const mb = await import('./routes/mailboxes.js');
  mb.transport.for = () => ({ verify: async () => { throw new Error('535 credenciales rechazadas'); } });
  assert.equal((await call(`/api/mailboxes/${boxId}/test`, { method: 'POST', cookie: adm })).res.status, 502);
  mb.transport.for = () => ({ verify: async () => true });
  assert.equal((await call(`/api/mailboxes/${boxId}/test`, { method: 'POST', cookie: adm })).json.ok, true);

  // datos: tres contactos de compras y uno que no
  const { rows: [co] } = await pool.query("SELECT id FROM companies WHERE name = 'Zeta Textil S.A.'");
  const mkContact = async (email, name, purchasing = true) => (await pool.query(
    `INSERT INTO contacts (company_id, email, first_name, name, language, country, is_purchasing, source, legal_basis) VALUES ($1, $2, $3, $3, 'es', 'MX', $4, 'prueba', 'interes_legitimo') RETURNING id`, [co.id, email, name, purchasing])).rows[0].id;
  const A = await mkContact('a@zeta-textil.test', 'Alicia'); const B = await mkContact('b@zeta-textil.test', 'Beto');
  const C = await mkContact('c@zeta-textil.test', 'Carla'); const N = await mkContact('n@zeta-textil.test', 'Nadia', false);
  const mkSeq = async (name, body) => {
    const s = (await call('/api/sequences', { method: 'POST', cookie: adm, body: { name } })).json.id;
    await call(`/api/sequences/${s}`, { method: 'PUT', cookie: adm, body: { name, steps: [
      { step: 1, language: 'es', subject: 'Hola {{firstName}}', body },
      { step: 2, language: 'es', subject: 'Seguimiento {{company}}', body: 'Segundo correo. {{senderName}}' }] } });
    return s;
  };
  const S1 = await mkSeq('Plana', 'Pedido mínimo {{moq}} para {{company}}.');
  const S2 = await mkSeq('Con línea', '{{firstLine}} Saludos.');
  const enroll = (seq, ids, cookie = adm) => call('/api/enrollments', { method: 'POST', cookie, body: { sequenceId: seq, contactIds: ids } });

  assert.equal((await enroll(S1, [A], lect)).res.status, 403);
  const er = await enroll(S1, [A, N]);
  assert.equal(er.json.enrolled, 1);
  assert.equal(er.json.skipped[0].reason, 'No es un cargo de compras');
  assert.equal((await enroll(S1, [A])).json.enrolled, 0); // ya inscrito

  // el motor no hace nada con el envío apagado, con configuración incompleta o con el buzón apagado
  const cfg = (await call('/api/config', { cookie: adm })).json;
  assert.equal((await tick(T0)).skipped, 'envío apagado');
  const full = { ...cfg, paymentTerms: '30% anticipo', capacityPerWeek: 2000, leadTimes: { sampleDays: 10, productionDays: 30 }, sender: { companyName: 'Fabrica Ejemplo', physicalAddress: 'Calle Falsa 123' }, sending: { windowStart: '08:00', windowEnd: '17:00', pacingSeconds: 60 } };
  assert.equal((await call('/api/config', { method: 'PUT', cookie: adm, body: full })).res.status, 200);
  assert.equal((await call('/api/enabled', { method: 'PUT', cookie: adm, body: { enabled: true } })).res.status, 200);
  assert.deepEqual((await tick(T0)).results, []); // buzón apagado
  assert.equal((await call(`/api/mailboxes/${boxId}`, { method: 'PATCH', cookie: adm, body: { active: true } })).res.status, 200);
  assert.equal((await tick(new Date(T0.getTime() - 11 * 3600000))).skipped, 'fuera de la ventana horaria'); // 22:00 local del día anterior

  // primer envío: un correo, con pie legal y cabecera de baja
  let t = await tick(T0);
  assert.equal(t.results[0].outcome, 'enviado');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'a@zeta-textil.test');
  assert.equal(sent[0].subject, 'Hola Alicia');
  assert.match(sent[0].text, /Pedido mínimo 300 para Zeta Textil S\.A\./);
  assert.match(sent[0].text, /Calle Falsa 123/);
  assert.match(sent[0].headers['List-Unsubscribe'], /^<http:\/\/app\.test\/api\/unsubscribe\//);
  assert.equal(sent[0].headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.equal((await pool.query("SELECT stage FROM companies WHERE id = $1", [co.id])).rows[0].stage, 'contactado');
  assert.deepEqual((await tick(mins(0))).results, []); // pausa entre correos
  assert.deepEqual((await tick(mins(5))).results, []); // el paso 2 aún no toca
  const enr = (await call('/api/enrollments', { cookie: adm })).json.find((e) => e.contactName === 'Alicia');
  assert.equal(enr.currentStep, 1);

  // paso 2 a los 3 días; al terminar, la inscripción se completa
  t = await tick(new Date(T0.getTime() + 3 * 86400000 + 3600000));
  assert.equal(t.results[0].outcome, 'enviado');
  assert.match(sent[1].subject, /Seguimiento Zeta Textil/);
  assert.deepEqual((await tick(new Date(T0.getTime() + 20 * 86400000))).results, []); // ya no queda nada por enviarle
  assert.equal((await call('/api/enrollments?status=completada', { cookie: adm })).json.length, 1);

  // baja por enlace: GET no hace nada, POST sí
  const tok = sent[0].headers['List-Unsubscribe'].match(/unsubscribe\/([^>]+)>/)[1];
  const g = await fetch(`${base}/api/unsubscribe/${tok}`);
  assert.equal(g.status, 200);
  assert.match(await g.text(), /<form method="post">/);
  assert.equal((await pool.query('SELECT email_status FROM contacts WHERE id = $1', [A])).rows[0].email_status, 'revisado');
  assert.equal((await fetch(`${base}/api/unsubscribe/${tok}`, { method: 'POST' })).status, 200);
  assert.equal((await pool.query('SELECT email_status FROM contacts WHERE id = $1', [A])).rows[0].email_status, 'baja');
  assert.equal((await pool.query("SELECT 1 FROM suppressions WHERE email = 'a@zeta-textil.test'")).rowCount, 1);
  assert.equal((await fetch(`${base}/api/unsubscribe/token-que-no-existe`, { method: 'POST' })).status, 404);
  assert.equal((await enroll(S1, [A])).json.skipped[0].reason, 'Está en la lista de bajas');

  // plantilla con primera línea sin aprobar: se bloquea con el motivo, no sale
  await enroll(S2, [C]);
  const before = sent.length;
  t = await tick(new Date(T0.getTime() + 21 * 86400000));
  assert.equal(t.results[0].outcome, 'bloqueada');
  assert.equal(sent.length, before);
  const blocked = (await call('/api/enrollments?status=bloqueada', { cookie: adm })).json[0];
  assert.match(blocked.lastError, /Primera línea/);
  await call(`/api/first-lines/${C}`, { method: 'PUT', cookie: adm, body: { text: 'Vi que Zeta Textil importa drill con regularidad.', approve: true } });
  assert.equal((await call(`/api/enrollments/${blocked.id}`, { method: 'PATCH', cookie: adm, body: { action: 'reanudar' } })).res.status, 200);
  t = await tick(new Date(T0.getTime() + 21 * 86400000 + 120000));
  assert.equal(t.results[0].outcome, 'enviado');
  assert.match(sent.at(-1).text, /^Vi que Zeta Textil importa drill/);

  // fallos de SMTP: se registran, se reintenta más tarde y a los tres seguidos el buzón se apaga
  await enroll(S1, [B]);
  failWith = '421 servicio no disponible';
  const D = 30 * 86400000;
  for (const h of [0, 2, 4]) assert.equal((await tick(new Date(T0.getTime() + D + h * 3600000))).results[0].outcome, 'fallido');
  const boxNow = (await call('/api/mailboxes', { cookie: adm })).json[0];
  assert.deepEqual([boxNow.active, boxNow.failCount], [false, 3]);
  assert.match(boxNow.lastError, /421/);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM emails WHERE status = 'fallido'")).rows[0].n, 3);
  assert.equal((await tick(new Date(T0.getTime() + D + 8 * 3600000))).results.length, 0); // apagado: no insiste

  // apagar el envío vuelve a frenar todo
  await call('/api/mailboxes/' + boxId, { method: 'PATCH', cookie: adm, body: { active: true } });
  failWith = null;
  await call('/api/enabled', { method: 'PUT', cookie: adm, body: { enabled: false } });
  assert.equal((await tick(new Date(T0.getTime() + D + 9 * 3600000))).skipped, 'envío apagado');
  await call('/api/config', { method: 'PUT', cookie: adm, body: cfg });
});

test('respuestas: lectura, clasificación, secuencia detenida, rebotes, bajas y permisos', { skip }, async () => {
  const { processMessages, runInboxTick } = await import('./inbox.js');
  const { inbox } = await import('./routes/replies.js');
  const mb = await import('./routes/mailboxes.js');
  const login = async (u, p) => (await call('/api/auth/login', { method: 'POST', body: { username: u, password: p } })).cookie;
  const adm = await login('admin1', 'clave-de-prueba-1');
  const lect = await login('lectura2', 'otra-clave-larga');

  assert.equal((await call('/api/replies', { cookie: lect })).res.status, 403);
  assert.equal((await call('/api/replies/count')).res.status, 401);

  // buzón con IMAP
  const { rows: [box0] } = await pool.query('SELECT id FROM mailboxes LIMIT 1');
  const boxId = box0.id;
  assert.equal((await call(`/api/mailboxes/${boxId}`, { method: 'PATCH', cookie: adm, body: { imapHost: 'imap.fabrica-ejemplo.test', imapPort: 993, active: true } })).res.status, 200);
  assert.equal((await call(`/api/mailboxes/${boxId}`, { method: 'PATCH', cookie: adm, body: { imapHost: 'no valido' } })).res.status, 400);
  mb.transport.imap = async () => { throw new Error('LOGIN fallido'); };
  assert.equal((await call(`/api/mailboxes/${boxId}/test-imap`, { method: 'POST', cookie: adm })).res.status, 502);
  mb.transport.imap = async () => true;
  assert.equal((await call(`/api/mailboxes/${boxId}/test-imap`, { method: 'POST', cookie: adm })).json.ok, true);

  // contactos con un correo enviado (message_id conocido) y su inscripción activa
  const { rows: [co] } = await pool.query("SELECT id FROM companies WHERE name = 'Zeta Textil S.A.'");
  const { rows: [seq] } = await pool.query('SELECT id FROM sequences LIMIT 1');
  const mk = async (email, name) => {
    const { rows: [c] } = await pool.query(`INSERT INTO contacts (company_id, email, first_name, name, language, country, is_purchasing, source, legal_basis) VALUES ($1, $2, $3, $3, 'es', 'MX', true, 'prueba', 'interes_legitimo') RETURNING id`, [co.id, email, name]);
    const { rows: [e] } = await pool.query('INSERT INTO enrollments (contact_id, sequence_id, mailbox_id, current_step, next_send_at) VALUES ($1, $2, $3, 1, now() + interval \'30 days\') RETURNING id', [c.id, seq.id, boxId]);
    await pool.query(`INSERT INTO emails (enrollment_id, contact_id, mailbox_id, step, subject, body, message_id, status) VALUES ($1, $2, $3, 1, 's', 'b', $4, 'enviado')`, [e.id, c.id, boxId, `<sent-${name}@test>`]);
    return { id: c.id, enrollmentId: e.id };
  };
  const R = await mk('r@zeta-textil.test', 'Rita'); const U = await mk('u@zeta-textil.test', 'Uriel'); const X = await mk('x@zeta-textil.test', 'Xavi');
  const O = await mk('o@zeta-textil.test', 'Olga'); const Bn = await mk('bn@zeta-textil.test', 'Bruno');
  await pool.query("UPDATE companies SET stage = 'contactado' WHERE id = $1", [co.id]);
  const state = async (c) => (await pool.query('SELECT status, last_error FROM enrollments WHERE id = $1', [c.enrollmentId])).rows[0];

  const msg = (over) => ({ messageId: `<in-${Math.random()}@x>`, inReplyTo: null, references: [], from: '', subject: 'Re: Hola', text: '', date: new Date(), headers: {}, contentType: 'text/plain', ...over });
  const ai = { messages: { create: async (req) => {
    const t = req.messages[0].content;
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(/precio|cotiz/i.test(t) ? { category: 'interesado', summary: 'Pide cotización' } : { category: 'no_interesado', summary: 'Rechaza' }) }] };
  } } };
  const box = { id: boxId };
  const run = (messages) => processMessages(pool, box, messages, { aiClient: ai });

  // 1) respuesta interesada (por Message-ID) → clasificada por IA, secuencia detenida, empresa "respondió"
  let out = await run([msg({ from: 'r@zeta-textil.test', inReplyTo: '<sent-Rita@test>', text: 'Hola, mándenme precios y cotización.\n\nOn Mon Luis wrote:\n> Pedido mínimo 300' })]);
  assert.equal(out.replies, 1);
  const rep = (await call('/api/replies', { cookie: adm })).json[0];
  assert.deepEqual([rep.category, rep.categorySource, rep.summary, rep.status], ['interesado', 'ia', 'Pide cotización', 'nueva']);
  assert.ok(!rep.body.includes('Pedido mínimo')); // lo citado se quita
  assert.deepEqual(await state(R), { status: 'detenida', last_error: 'Respondió' });
  assert.equal((await pool.query('SELECT stage FROM companies WHERE id = $1', [co.id])).rows[0].stage, 'respondio');
  assert.equal((await call('/api/replies/count', { cookie: adm })).json.new, 1);
  assert.equal((await run([msg({ messageId: rep.id && (await pool.query('SELECT message_id FROM replies WHERE id = $1', [rep.id])).rows[0].message_id, from: 'r@zeta-textil.test' })])).replies, 0); // mismo mensaje: no se duplica

  // 2) pide la baja → regla (sin IA), correo bloqueado
  out = await run([msg({ from: 'u@zeta-textil.test', references: ['<sent-Uriel@test>'], text: 'Please unsubscribe me from this list.' })]);
  assert.equal((await pool.query("SELECT category, category_source FROM replies WHERE contact_id = $1", [U.id])).rows[0].category, 'baja');
  assert.equal((await pool.query('SELECT email_status FROM contacts WHERE id = $1', [U.id])).rows[0].email_status, 'baja');
  assert.equal((await pool.query("SELECT 1 FROM suppressions WHERE email = 'u@zeta-textil.test'")).rowCount, 1);

  // 3) respuesta automática: se anota, NO frena la secuencia
  out = await run([msg({ from: 'x@zeta-textil.test', inReplyTo: '<sent-Xavi@test>', subject: 'Fuera de la oficina', text: 'Vuelvo el lunes', headers: { 'auto-submitted': 'auto-replied' } })]);
  assert.equal(out.auto, 1);
  assert.equal((await state(X)).status, 'activa');
  assert.equal((await call('/api/replies', { cookie: adm })).json.some((r) => r.contactId === X.id), false); // no sale en la bandeja

  // 4) rebote duro frena y marca; rebote temporal solo se anota
  out = await run([msg({ from: 'MAILER-DAEMON@mx.test', subject: 'Undelivered Mail Returned', text: 'Final-Recipient: rfc822; o@zeta-textil.test\nStatus: 5.1.1\nuser unknown' })]);
  assert.equal(out.bounces, 1);
  assert.equal((await pool.query('SELECT email_status FROM contacts WHERE id = $1', [O.id])).rows[0].email_status, 'rebotado');
  assert.equal((await state(O)).last_error, 'El correo rebotó');
  await run([msg({ from: 'postmaster@mx.test', subject: 'Delivery Status Notification', text: 'Final-Recipient: rfc822; bn@zeta-textil.test\nStatus: 4.2.2\nmailbox full' })]);
  assert.equal((await pool.query('SELECT email_status FROM contacts WHERE id = $1', [Bn.id])).rows[0].email_status, 'revisado');
  assert.equal((await state(Bn)).status, 'activa');

  // 5) mensajes de desconocidos no se guardan; sin IA queda "otro" para una persona
  out = await run([msg({ from: 'desconocido@otro.test', text: 'hola' })]);
  assert.equal(out.ignored, 1);
  const noAi = await processMessages(pool, box, [msg({ from: 'bn@zeta-textil.test', inReplyTo: '<sent-Bruno@test>', text: 'Gracias, lo reviso con mi equipo.' })], { aiClient: null });
  assert.equal(noAi.replies, 1);
  assert.equal((await pool.query("SELECT category, category_source FROM replies WHERE contact_id = $1 AND kind = 'respuesta'", [Bn.id])).rows[0].category, 'otro');

  // la persona corrige y revisa
  const bruno = (await call('/api/replies?status=nueva', { cookie: adm })).json.find((r) => r.contactId === Bn.id);
  assert.equal((await call(`/api/replies/${bruno.id}`, { method: 'PATCH', cookie: adm, body: { category: 'inventada' } })).res.status, 400);
  assert.equal((await call(`/api/replies/${bruno.id}`, { method: 'PATCH', cookie: adm, body: { category: 'pregunta', status: 'revisada' } })).res.status, 200);
  const fixed = (await call('/api/replies?category=pregunta', { cookie: adm })).json[0];
  assert.deepEqual([fixed.categorySource, fixed.status], ['persona', 'revisada']);

  // vuelta de lectura completa con un lector falso: respeta el interruptor, guarda el avance y reporta errores
  await call('/api/enabled', { method: 'PUT', cookie: adm, body: { enabled: false } });
  assert.match((await runInboxTick({ fetcher: async () => ({ messages: [], lastUid: 1, uidValidity: 1 }) })).skipped, /apagados/);
  const cfg = (await call('/api/config', { cookie: adm })).json;
  await pool.query("INSERT INTO app_settings (key, value) VALUES ('b2b_enabled', 'true') ON CONFLICT (key) DO UPDATE SET value = 'true'");
  const tickOut = await runInboxTick({ fetcher: async () => ({ messages: [], lastUid: 42, uidValidity: 7 }), aiClient: null });
  assert.equal(tickOut.boxes[0].replies, 0);
  const { rows: [b] } = await pool.query('SELECT imap_last_uid, imap_uidvalidity, imap_error FROM mailboxes WHERE id = $1', [boxId]);
  assert.deepEqual([Number(b.imap_last_uid), Number(b.imap_uidvalidity), b.imap_error], [42, 7, null]);
  const bad = await runInboxTick({ fetcher: async () => { throw new Error('connect ETIMEDOUT'); } });
  assert.match(bad.boxes[0].error, /ETIMEDOUT/);
  assert.match((await call('/api/mailboxes', { cookie: adm })).json[0].imapError, /ETIMEDOUT/);
  inbox.tick = async () => ({ boxes: [] });
  assert.equal((await call('/api/replies/check', { method: 'POST', cookie: adm })).res.status, 200);
  await pool.query("DELETE FROM app_settings WHERE key = 'b2b_enabled'");
  assert.ok(cfg);
});

test('pipeline: cotizaciones con avisos y etapa que avanza, actividades y tablero', { skip }, async () => {
  const login = async (u, p) => (await call('/api/auth/login', { method: 'POST', body: { username: u, password: p } })).cookie;
  const adm = await login('admin1', 'clave-de-prueba-1');
  const lect = await login('lectura2', 'otra-clave-larga');
  assert.equal((await call('/api/quotes', { cookie: lect })).res.status, 403);
  assert.equal((await call('/api/pipeline', { cookie: lect })).res.status, 403);

  const { rows: [co] } = await pool.query("SELECT id FROM companies WHERE name = 'Zeta Textil S.A.'");
  await pool.query("UPDATE companies SET stage = 'contactado' WHERE id = $1", [co.id]);
  const cfg = (await call('/api/config', { cookie: adm })).json;
  const mk = (body) => call('/api/quotes', { method: 'POST', cookie: adm, body: { companyId: co.id, product: 'Drill 8 oz', quantity: 500, unitPrice: 22, ...body } });

  // validaciones y condiciones tomadas de la configuración (pago y plazo ya están completos por el test de envíos)
  assert.equal((await mk({ quantity: 0 })).res.status, 400);
  assert.equal((await mk({ unitPrice: -1 })).res.status, 400);
  assert.equal((await mk({ product: ' ' })).res.status, 400);
  assert.equal((await mk({})).res.status, 400); // sin condiciones de pago en la configuración no se inventan
  await call('/api/config', { method: 'PUT', cookie: adm, body: { ...cfg, paymentTerms: '30% anticipo', leadTimes: { sampleDays: 10, productionDays: 30 } } });
  const cfgNow = (await call('/api/config', { cookie: adm })).json;
  const q = await mk({});
  assert.equal(q.res.status, 201);
  assert.equal(q.json.incoterm, cfgNow.incoterm);
  assert.equal(q.json.paymentTerms, '30% anticipo');
  assert.equal(q.json.leadDays, 30);
  assert.equal(q.json.total, 11000);
  assert.deepEqual(q.json.warnings, []);
  assert.match(q.json.number, /^COT-\d{4}$/);
  const cheap = await mk({ quantity: 10, unitPrice: 5 });
  assert.equal(cheap.json.warnings.length, 2);

  // editar borrador sí; saltarse estados no; al enviar la empresa pasa a "cotizando"
  assert.equal((await call(`/api/quotes/${q.json.id}`, { method: 'PATCH', cookie: adm, body: { unitPrice: 24 } })).json.total, 12000);
  assert.equal((await call(`/api/quotes/${q.json.id}`, { method: 'PATCH', cookie: adm, body: { status: 'aceptada' } })).res.status, 400);
  assert.equal((await call(`/api/quotes/${q.json.id}`, { method: 'PATCH', cookie: adm, body: { status: 'enviada' } })).res.status, 200);
  assert.equal((await pool.query('SELECT stage FROM companies WHERE id = $1', [co.id])).rows[0].stage, 'cotizando');
  assert.equal((await call(`/api/quotes/${q.json.id}`, { method: 'PATCH', cookie: adm, body: { unitPrice: 1 } })).res.status, 400); // ya enviada
  assert.equal((await call(`/api/quotes/${q.json.id}`, { method: 'DELETE', cookie: adm })).res.status, 400);
  assert.equal((await call(`/api/quotes/${cheap.json.id}`, { method: 'DELETE', cookie: adm })).res.status, 200);
  assert.equal((await call(`/api/quotes/${q.json.id}`, { method: 'PATCH', cookie: adm, body: { status: 'aceptada' } })).res.status, 200);
  assert.equal((await pool.query('SELECT stage FROM companies WHERE id = $1', [co.id])).rows[0].stage, 'pedido_prueba');
  assert.equal((await call(`/api/quotes?companyId=${co.id}`, { cookie: adm })).json.length, 1);

  // actividades: la tarea exige fecha; completar y borrar
  const act = (body) => call('/api/activities', { method: 'POST', cookie: adm, body: { companyId: co.id, ...body } });
  assert.equal((await act({ kind: 'tarea', text: 'Llamar' })).res.status, 400);
  assert.equal((await act({ kind: 'raro', text: 'x' })).res.status, 400);
  assert.equal((await act({ kind: 'nota', text: 'Prefiere muestras por DHL' })).res.status, 201);
  const past = await act({ kind: 'tarea', text: 'Enviar muestras', dueAt: new Date(Date.now() - 86400000).toISOString() });
  assert.equal(past.res.status, 201);

  // tablero: aparece en su columna con tarea vencida y cotización abierta = 0 (ya aceptada)
  const board = (await call('/api/pipeline', { cookie: adm })).json;
  const card = board.stages.find((c) => c.stage === 'pedido_prueba').cards.find((c) => c.id === co.id);
  assert.deepEqual([card.pendingTasks, card.overdueTasks, card.openQuote], [1, 1, 0]);
  assert.equal((await call('/api/activities?pending=1', { cookie: adm })).json.length, 1);
  assert.equal((await call(`/api/activities/${past.json.id}`, { method: 'PATCH', cookie: adm, body: { done: true } })).res.status, 200);
  assert.equal((await call('/api/activities?pending=1', { cookie: adm })).json.length, 0);

  // ficha de empresa
  const det = (await call(`/api/pipeline/${co.id}`, { cookie: adm })).json;
  assert.equal(det.company.name, 'Zeta Textil S.A.');
  assert.ok(det.contacts.length > 0);
  assert.equal((await call('/api/pipeline/99999', { cookie: adm })).res.status, 404);
  await call('/api/config', { method: 'PUT', cookie: adm, body: cfg });
  assert.equal((await call(`/api/activities/${past.json.id}`, { method: 'DELETE', cookie: adm })).res.status, 200);
});

test('métricas: embudo, envíos por día, tasas y permisos', { skip }, async () => {
  const login = async (u, p) => (await call('/api/auth/login', { method: 'POST', body: { username: u, password: p } })).cookie;
  const adm = await login('admin1', 'clave-de-prueba-1');
  const lect = await login('lectura2', 'otra-clave-larga');
  assert.equal((await call('/api/metrics', { cookie: lect })).res.status, 403);
  assert.equal((await call('/api/metrics')).res.status, 401);

  const m = (await call('/api/metrics?days=90', { cookie: adm })).json;
  assert.equal(m.days, 90);
  assert.equal((await call('/api/metrics?days=5', { cookie: adm })).json.days, 30); // periodo fuera de la lista
  // el embudo es acumulado: nunca crece al avanzar de etapa
  const r = m.funnel.map((f) => f.reached);
  assert.ok(r.every((v, i) => i === 0 || v <= r[i - 1]));
  const { rows: [{ n }] } = await pool.query("SELECT count(*)::int AS n FROM companies WHERE stage <> 'descartado'");
  assert.equal(r[0], n);
  // series y totales coinciden con la tabla de correos
  assert.equal(m.emails.perDay.length, 90);
  assert.equal(m.emails.perDay.reduce((a, d) => a + d.n, 0), m.emails.sent);
  const { rows: [e] } = await pool.query("SELECT count(*) FILTER (WHERE status = 'enviado')::int AS s FROM emails WHERE sent_at >= now() - interval '90 days' AND sent_at <= now()");
  assert.equal(m.emails.sent, e.s);
  // tasas coherentes: con correos enviados hay tasa; son porcentajes
  if (m.emails.contacts > 0) assert.ok(m.replies.replyRate >= 0 && m.replies.replyRate <= 100);
  assert.ok(m.sequences.every((s) => s.replied <= s.sent || s.sent === 0 || s.replied >= 0));
  assert.ok(m.quotes.byStatus.aceptada.n >= 1); // la cotización aceptada del test de pipeline
  assert.ok(m.quotes.accepted > 0);
  assert.ok(!JSON.stringify(m).includes('zeta-textil')); // solo agregados: ningún dato de compradores (solo la dirección del buzón propio)
});

test('pipeline avanzado: filtros, valor ponderado, mover con motivo, responsable, etiquetas, línea de tiempo, CSV y ajustes', { skip }, async () => {
  const login = async (u, p) => (await call('/api/auth/login', { method: 'POST', body: { username: u, password: p } })).cookie;
  const adm = await login('admin1', 'clave-de-prueba-1');
  const com = await login('comer1', 'clave-de-prueba-1');
  const lect = await login('lectura2', 'otra-clave-larga');
  const get = (path, cookie = adm) => call(path, { cookie });
  const { rows: [co] } = await pool.query("SELECT id FROM companies WHERE name = 'Zeta Textil S.A.'");
  const { rows: [other] } = await pool.query("SELECT id, name FROM companies WHERE id <> $1 AND stage = 'nuevo' ORDER BY id LIMIT 1", [co.id]);

  // ajustes: solo admin escribe; sin probabilidades no hay ponderado
  assert.equal((await get('/api/pipeline/config', lect)).res.status, 403);
  let board = (await get('/api/pipeline')).json;
  assert.equal(board.summary.weighted, null);
  assert.equal((await call('/api/pipeline/config', { method: 'PUT', cookie: com, body: {} })).res.status, 403);
  assert.equal((await call('/api/pipeline/config', { method: 'PUT', cookie: adm, body: { staleDays: 0, lostReasons: ['x1'] } })).res.status, 400);
  const probs = { nuevo: 5, cotizando: 40, pedido_prueba: 70, cliente: 100 };
  const saved = await call('/api/pipeline/config', { method: 'PUT', cookie: adm, body: { staleDays: 7, lostReasons: ['Precio muy alto', 'Ya tiene proveedor'], probabilities: probs } });
  assert.equal(saved.res.status, 200);
  assert.deepEqual((await get('/api/pipeline/config')).json.lostReasons, ['Precio muy alto', 'Ya tiene proveedor']);

  // valor estimado, etiquetas y responsable
  assert.equal((await call('/api/pipeline/' + other.id, { method: 'PATCH', cookie: adm, body: { estimatedValue: -5 } })).res.status, 400);
  assert.equal((await call('/api/pipeline/' + other.id, { method: 'PATCH', cookie: adm, body: { estimatedValue: 10000, tags: ['Denim', ' denim ', 'Prioridad'] } })).res.status, 200);
  const assignees = (await get('/api/pipeline/assignees')).json;
  assert.ok(assignees.length >= 2);
  const comerId = assignees.find((u) => u.fullName).id;
  assert.equal((await call('/api/pipeline/' + other.id, { method: 'PATCH', cookie: adm, body: { ownerId: 999999 } })).res.status, 400);
  assert.equal((await call('/api/pipeline/' + other.id, { method: 'PATCH', cookie: adm, body: { ownerId: comerId } })).res.status, 200);
  assert.equal((await call('/api/pipeline/bulk-assign', { method: 'POST', cookie: adm, body: { ids: [], userId: comerId } })).res.status, 400);

  // tablero: valor, ponderado, filtros por etiqueta/responsable/búsqueda
  board = (await get('/api/pipeline')).json;
  const nuevo = board.stages.find((s) => s.stage === 'nuevo');
  const card = nuevo.cards.find((c) => c.id === other.id);
  assert.deepEqual([card.value, card.ownerId, card.tags], [10000, comerId, ['denim', 'prioridad']]);
  assert.ok(nuevo.value >= 10000);
  assert.equal(nuevo.weighted, Math.round(nuevo.value * 5) / 100);
  assert.equal(board.summary.weighted !== null, true);
  const byTag = (await get('/api/pipeline?tag=prioridad')).json;
  assert.equal(byTag.summary.count, 1);
  assert.equal((await get('/api/pipeline?owner=unassigned')).json.stages.some((s) => s.cards.some((c) => c.id === other.id)), false);
  assert.equal((await get('/api/pipeline?owner=' + comerId)).json.summary.count >= 1, true);
  assert.equal((await get('/api/pipeline?q=' + encodeURIComponent(other.name.toLowerCase().slice(0, 4)))).json.summary.count >= 1, true);

  // desatendidas: una empresa vieja sin actividad aparece; la que acaba de cambiar no
  await pool.query("UPDATE companies SET stage_changed_at = now() - interval '30 days' WHERE id = $1", [other.id]);
  const stale = (await get('/api/pipeline?stale=1')).json;
  assert.ok(stale.stages.find((s) => s.stage === 'nuevo').cards.some((c) => c.id === other.id && c.stale));
  assert.equal(stale.stages.find((s) => s.stage === 'pedido_prueba').cards.some((c) => c.id === co.id), false);

  // mover: etapa inválida, perder exige motivo, ganar guarda valor, y el trigger fecha el cambio
  const move = (id, body) => call('/api/pipeline/' + id + '/move', { method: 'POST', cookie: adm, body });
  assert.equal((await move(other.id, { stage: 'inventada' })).res.status, 400);
  assert.equal((await move(other.id, { stage: 'descartado' })).res.status, 400);
  assert.equal((await move(co.id, { stage: 'cliente', wonValue: -1 })).res.status, 400);
  assert.equal((await move(co.id, { stage: 'cliente', wonValue: 25000 })).res.status, 200);
  const { rows: [won] } = await pool.query('SELECT stage, won_value::float8 AS w, closed_at, stage_changed_at FROM companies WHERE id = $1', [co.id]);
  assert.deepEqual([won.stage, won.w], ['cliente', 25000]);
  assert.ok(won.closed_at && Date.now() - new Date(won.stage_changed_at).getTime() < 60000);
  assert.equal((await get('/api/pipeline')).json.summary.won >= 25000, true);
  assert.equal((await move(co.id, { stage: 'cotizando' })).res.status, 200); // reabrir limpia el valor ganado
  assert.equal((await pool.query('SELECT won_value, closed_at FROM companies WHERE id = $1', [co.id])).rows[0].won_value, null);
  assert.equal((await move(other.id, { stage: 'descartado', lostReason: 'Precio muy alto' })).res.status, 200);
  assert.equal((await pool.query('SELECT discard_reason FROM companies WHERE id = $1', [other.id])).rows[0].discard_reason, 'Precio muy alto');
  assert.equal((await get('/api/pipeline')).json.stages.some((s) => s.cards.some((c) => c.id === other.id)), false);
  assert.equal((await move(other.id, { stage: 'descartado', lostReason: 'otra vez' })).json.unchanged, true);

  // llamada con resultado y línea de tiempo (etapa, llamada, cotización)
  const call1 = await call('/api/activities', { method: 'POST', cookie: adm, body: { companyId: co.id, kind: 'llamada', text: 'Habló con compras', outcome: 'contesto' } });
  assert.equal(call1.res.status, 201);
  assert.equal((await call('/api/activities', { method: 'POST', cookie: adm, body: { companyId: co.id, kind: 'nota', text: 'x', outcome: 'contesto' } })).res.status, 400);
  const tl = (await get('/api/pipeline/' + co.id + '/timeline')).json;
  const types = new Set(tl.map((t) => t.type));
  for (const t of ['etapa', 'llamada', 'cotizacion', 'correo']) assert.ok(types.has(t), 'falta ' + t);
  assert.ok(tl.some((t) => t.type === 'etapa' && /cliente/.test(t.text)));
  assert.ok(tl.every((t, i) => i === 0 || new Date(tl[i - 1].at) >= new Date(t.at)));
  assert.equal((await get('/api/pipeline/' + co.id + '/timeline', lect)).res.status, 403);

  // CSV: encabezado, filtros y neutralización de fórmulas
  await pool.query("UPDATE companies SET name = '=1+1 Prueba' WHERE id = $1", [co.id]);
  const csv = await fetch(base + '/api/pipeline/export.csv', { headers: { cookie: adm } });
  assert.equal(csv.status, 200);
  const text = await csv.text();
  assert.match(text, /^Empresa,País,Etapa/); // fetch quita el BOM al decodificar; el navegador lo conserva para Excel
  assert.ok(text.includes("'=1+1 Prueba"));
  assert.ok(!/(^|,)=1\+1/m.test(text));
  await pool.query("UPDATE companies SET name = 'Zeta Textil S.A.' WHERE id = $1", [co.id]);
  assert.equal((await fetch(base + '/api/pipeline/export.csv')).status, 401);
});

test('endurecimiento: salud con base, cabeceras, límite general y registro sin parámetros', { skip }, async () => {
  const h = await fetch(base + '/api/health');
  assert.deepEqual([h.status, (await h.json()).ok], [200, true]);
  assert.equal(h.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(h.headers.get('x-powered-by'), null);
  assert.match(h.headers.get('content-security-policy'), /default-src 'none'/);
  assert.equal(h.headers.get('cache-control'), 'no-store');

  // el registro de accesos no escribe la query (puede traer buscadores o tokens) ni el token de baja
  const logs = []; const orig = console.log; console.log = (...a) => { logs.push(a.join(' ')); };
  try { await fetch(base + '/api/pipeline?q=secreto-buscado'); await fetch(base + '/api/unsubscribe/TOKEN-SECRETO-123'); await new Promise((r) => setTimeout(r, 100)); } finally { console.log = orig; }
  const line = logs.join('\n');
  assert.ok(line.includes('"p":"/api/pipeline"') && line.includes('/unsubscribe/:token'));
  assert.ok(!line.includes('secreto-buscado') && !line.includes('TOKEN-SECRETO-123'));
});
