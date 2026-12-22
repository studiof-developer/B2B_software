import test from 'node:test';
import assert from 'node:assert/strict';
import { buildValues, extractVars, renderMessage, validateSteps, validateTemplate } from './templates.js';
import { DEFAULT_CONFIG, withDefaults } from './config.js';

const config = withDefaults({
  moq: 300, paymentTerms: '30% anticipo', capacityPerWeek: 2000, leadTimes: { sampleDays: 10, productionDays: 30 },
  sender: { companyName: 'Fabrica Ejemplo', physicalAddress: 'Calle Falsa 123, Ciudad Ejemplo' },
});
const ctx = { contact: { firstName: 'Ana', name: 'Ana Ejemplo', country: 'MX' }, company: { name: 'Zeta Textil' }, config, firstLine: 'Vi que importan drill.', senderName: 'Luis' };

test('extractVars y validateTemplate', () => {
  assert.deepEqual(extractVars('Hola {{firstName}} y {{ moq }} {{firstName}}'), ['firstName', 'moq']);
  assert.throws(() => validateTemplate({ subject: 'x', body: 'Hola {{nombre}}' }), /Variable desconocida/);
  assert.throws(() => validateTemplate({ subject: '', body: 'x' }), /asunto/);
  assert.throws(() => validateTemplate({ subject: 'x', body: 'Con arancel 0 % para ti' }), /tariffClaim/);
  assert.throws(() => validateTemplate({ subject: 'Duty-free garments', body: 'x' }), /tariffClaim/);
  assert.equal(validateTemplate({ subject: ' Hola ', body: ' {{tariffClaim}} ' }).subject, 'Hola');
});

test('validateSteps: repetidos, idioma y paso', () => {
  const ok = { step: 1, language: 'es', subject: 'a', body: 'b' };
  assert.equal(validateSteps([ok, { ...ok, language: 'en' }]).length, 2);
  assert.throws(() => validateSteps([ok, ok]), /repetido/);
  assert.throws(() => validateSteps([{ ...ok, language: 'fr' }]), /idioma/);
  assert.throws(() => validateSteps([{ ...ok, step: 11 }]), /1 a 10/);
  assert.throws(() => validateSteps([]), /al menos/);
});

test('renderMessage arma el mensaje con pie y bloquea si falta un dato', () => {
  const values = buildValues(ctx);
  const m = renderMessage({ subject: 'Para {{company}}', body: '{{firstLine}} MOQ {{moq}}, FOB {{fobMin}}-{{fobMax}} {{currency}}. Saludos, {{senderName}}', language: 'es' }, values, 'https://x.test/baja/1');
  assert.equal(m.ready, true);
  assert.equal(m.subject, 'Para Zeta Textil');
  assert.match(m.body, /MOQ 300, FOB 18-30 USD/);
  assert.match(m.body, /Calle Falsa 123/);
  assert.match(m.body, /date de baja aquí: https:\/\/x\.test\/baja\/1/);

  // claim sin confirmar: no existe, bloquea
  const claim = renderMessage({ subject: 's', body: '{{tariffClaim}}', language: 'en' }, values, 'u');
  assert.deepEqual(claim.missing.map((x) => x.name), ['tariffClaim']);
  assert.equal(claim.ready, false);
  // confirmado: sale el texto de gerencia
  const confirmed = withDefaults({ claims: { tariffAdvantage: { text: 'Texto de gerencia', confirmed: true } } }, config);
  assert.match(renderMessage({ subject: 's', body: '{{tariffClaim}}', language: 'en' }, buildValues({ ...ctx, config: confirmed }), 'u').body, /Texto de gerencia/);
  // texto escrito pero sin confirmar sigue bloqueado
  const unconfirmed = withDefaults({ claims: { tariffAdvantage: { text: 'Texto', confirmed: false } } }, config);
  assert.equal(renderMessage({ subject: 's', body: '{{tariffClaim}}', language: 'en' }, buildValues({ ...ctx, config: unconfirmed }), 'u').ready, false);
});

test('sin configuración completa, sin enlace de baja o sin primera línea, no se arma', () => {
  const empty = buildValues({ ...ctx, config: DEFAULT_CONFIG, firstLine: null });
  const m = renderMessage({ subject: 's', body: '{{firstLine}} {{paymentTerms}}', language: 'en' }, empty, null);
  const names = m.missing.map((x) => x.name);
  for (const n of ['firstLine', 'paymentTerms', 'senderCompany', 'senderAddress', 'unsubscribeUrl']) assert.ok(names.includes(n), n);
  assert.equal(m.ready, false);
});
