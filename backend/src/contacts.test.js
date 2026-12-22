// Todos los datos son inventados (dominios .test).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contactLanguage, isPurchasingTitle, matchCompany, normalizeContacts, reviewContacts, suggestContactMapping } from './contacts.js';
import { domainSuggestion, findDeadDomains, isPersonalDomain, normalizeEmail } from './emailCheck.js';

test('cargos de compras en inglés, español y portugués', () => {
  for (const t of ['Senior Buyer', 'Sourcing Manager', 'Fashion Merchandiser', 'Head of Product', 'Director of Procurement', 'Purchasing Agent',
    'Director de Compras', 'Compradora de Moda', 'Jefe de Producto', 'Gerente de Abastecimiento',
    'Gerente de Compras', 'Diretor de Suprimentos', 'Gerente de Produto', 'Comprador Sênior']) assert.equal(isPurchasingTitle(t), true, t);
  for (const t of ['Recursos Humanos', 'CEO', 'Marketing Manager', 'Software Engineer', 'Contadora', 'Diretor Financeiro', '', null]) assert.equal(isPurchasingTitle(t), false, String(t));
});

test('correos: formato, errores de dominio y personales', () => {
  assert.equal(normalizeEmail(' Ana.Lopez@Acme-Moda.test '), 'ana.lopez@acme-moda.test');
  for (const bad of ['sin-arroba', 'a@b', 'a b@c.test', '.a@c.test', 'a..b@c.test', '']) assert.equal(normalizeEmail(bad), null, bad);
  assert.equal(domainSuggestion('ana@gmial.com'), 'ana@gmail.com');
  assert.equal(domainSuggestion('ana@acme.test'), null);
  for (const d of ['gmail.com', 'hotmail.com', 'outlook.com', 'yahoo.com', 'yahoo.com.mx', 'hotmail.es', 'outlook.com.br', 'yahoo.co.uk']) assert.equal(isPersonalDomain(d), true, d);
  for (const d of ['acme.test', 'livestock.test', 'gmail-moda.test']) assert.equal(isPersonalDomain(d), false, d);
});

test('findDeadDomains: solo marca los que con seguridad no reciben correo', async () => {
  const gone = Object.assign(new Error('x'), { code: 'ENOTFOUND' });
  const dns = {
    resolveMx: async (d) => { if (d === 'ok.test') return [{ exchange: 'mx.ok.test' }]; if (d === 'caido.test') throw Object.assign(new Error('t'), { code: 'ETIMEOUT' }); throw gone; },
    resolve4: async (d) => { if (d === 'soloa.test') return ['1.2.3.4']; throw gone; },
  };
  const dead = await findDeadDomains(['ok.test', 'soloa.test', 'nada.test', 'caido.test', 'ok.test'], dns);
  assert.deepEqual([...dead], ['nada.test']); // el que falla por red se deja pasar
});

const headersApollo = ['First Name', 'Last Name', 'Title', 'Company', 'Email', 'Person Linkedin Url', 'Website', 'Country'];
test('suggestContactMapping: formato Apollo y formato simple', () => {
  const a = suggestContactMapping(headersApollo);
  assert.deepEqual([a.firstName, a.lastName, a.title, a.company, a.email, a.linkedin, a.domain, a.country], headersApollo.slice());
  const s = suggestContactMapping(['nombre completo', 'correo', 'cargo', 'empresa', 'idioma']);
  assert.deepEqual([s.name, s.email, s.title, s.company, s.language], ['nombre completo', 'correo', 'cargo', 'empresa', 'idioma']);
});

const markets = [{ code: 'US', language: 'en' }, { code: 'MX', language: 'es' }, { code: 'BR', language: 'pt' }];
const mapA = suggestContactMapping(headersApollo);
const raw = (o) => ({ 'First Name': 'Ana', 'Last Name': 'Lopez', Title: 'Buyer', Company: 'Acme Moda Inc.', Email: 'ana@acme-moda.test', 'Person Linkedin Url': 'https://linkedin.com/in/ejemplo', Website: 'https://www.acme-moda.test', Country: 'United States', ...o });

test('normalizeContacts: nombre, idioma por mercado, empresa y dominio normalizados', () => {
  const [c] = normalizeContacts([raw({})], mapA, { markets });
  assert.deepEqual([c.row, c.email, c.firstName, c.name, c.nameNorm, c.domain, c.country, c.language], [2, 'ana@acme-moda.test', 'Ana', 'Ana Lopez', 'acme moda', 'acme-moda.test', 'US', 'en']);
  const [br] = normalizeContacts([raw({ Country: 'Brasil' })], mapA, { markets });
  assert.equal(br.language, 'pt');
  const [simple] = normalizeContacts([{ nombre: 'Luis Pérez', correo: 'luis@x.test' }], suggestContactMapping(['nombre', 'correo']), { markets });
  assert.deepEqual([simple.name, simple.firstName], ['Luis Pérez', 'Luis']);
  assert.equal(contactLanguage('Portugués', null, markets), 'pt');
});

const companies = [
  { id: 1, nameNorm: 'acme moda', country: 'US', domain: null },
  { id: 2, nameNorm: 'acme moda', country: 'MX', domain: null },
  { id: 3, nameNorm: 'beta jeans', country: 'MX', domain: 'beta-jeans.test' },
];
test('matchCompany: por dominio, por nombre y país; ambiguo no se asocia', () => {
  const m = (o) => matchCompany({ email: null, domain: null, country: null, nameNorm: null, ...o }, companies);
  assert.equal(m({ domain: 'beta-jeans.test' }), 3);
  assert.equal(m({ email: 'x@beta-jeans.test' }), 3);
  assert.equal(m({ email: 'x@gmail.com', nameNorm: 'acme moda', country: 'MX' }), 2);
  assert.equal(m({ nameNorm: 'acme moda' }), null); // existe en dos países: no se adivina
  assert.equal(m({ nameNorm: 'beta jeans' }), 3);
  assert.equal(m({ nameNorm: 'otra' }), null);
});

test('reviewContacts: motivos de exclusión, notas y caso por caso', () => {
  const rows = [
    raw({}),                                                          // 2 ok
    raw({ Email: 'ANA@acme-moda.test' }),                             // 3 repetido
    raw({ Email: 'juan@gmial.com' }),                                 // 4 typo
    raw({ Email: 'maria@gmail.com' }),                                // 5 personal
    raw({ Email: 'pedro@hotmail.com' }),                              // 6 personal permitido
    raw({ Email: 'baja@acme-moda.test' }),                            // 7 baja por correo
    raw({ Email: 'x@bloqueado.test' }),                               // 8 baja por dominio
    raw({ Email: 'viejo@acme-moda.test' }),                           // 9 ya existe
    raw({ Email: 'roto@sinmx.test' }),                                // 10 sin MX
    raw({ Email: 'mal-escrito' }),                                    // 11 formato
    raw({ Email: '' }),                                               // 12 sin correo
    raw({ Email: 'rh@otra.test', Title: 'Recursos Humanos', Company: 'Empresa Nueva', Country: '' }), // 13 ok con notas
  ];
  const out = reviewContacts(normalizeContacts(rows, mapA, { markets }), {
    companies, suppressedEmails: new Map([['baja@acme-moda.test', 'pidió la baja']]), suppressedDomains: new Map([['bloqueado.test', 'dominio bloqueado']]),
    existingEmails: new Set(['viejo@acme-moda.test']), deadDomains: new Set(['sinmx.test']), allowPersonal: new Set(['pedro@hotmail.com']),
  });
  const by = (row) => out.find((o) => o.row === row);
  const codes = (row) => by(row).reasons.map((r) => r.code);
  assert.equal(by(2).status, 'accept');
  assert.equal(by(2).companyId, 1);
  assert.equal(by(2).isPurchasing, true);
  assert.deepEqual(codes(3), ['repetido']);
  assert.deepEqual(codes(4), ['typo']);
  assert.deepEqual(codes(5), ['personal']);
  assert.equal(by(6).status, 'accept');
  assert.deepEqual(by(6).notes.slice(0, 1), ['Correo personal permitido']);
  assert.deepEqual(codes(7), ['baja']);
  assert.deepEqual(codes(8), ['baja']);
  assert.deepEqual(codes(9), ['existe']);
  assert.deepEqual(codes(10), ['mx']);
  assert.deepEqual(codes(11), ['formato']);
  assert.deepEqual(codes(12), ['sin_correo']);
  assert.equal(by(13).status, 'accept');
  assert.deepEqual(by(13).notes, ['No es un cargo de compras', 'Sin empresa asociada']);
  assert.match(by(4).reasons[0].text, /gmail\.com/);
});
