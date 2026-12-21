import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, isReadyToSend, missingFields, validateConfig, withDefaults } from './config.js';

const complete = () => validateConfig({
  paymentTerms: '30% anticipo, 70% contra copia de B/L', capacityPerWeek: 2000,
  leadTimes: { sampleDays: 10, productionDays: 45 },
  sender: { physicalAddress: 'Calle Ejemplo 1, Ciudad (dato de ejemplo)', companyName: 'Empresa de Ejemplo S.A.' },
});
const reject = (patch, msg) => assert.throws(() => validateConfig({ ...patch }), (e) => e.status === 400 && msg.test(e.message));

test('valores por defecto: los pendientes de gerencia quedan en la lista de faltantes', () => {
  const paths = missingFields(DEFAULT_CONFIG).map((m) => m.path);
  assert.deepEqual(paths, ['paymentTerms', 'capacityPerWeek', 'leadTimes.sampleDays', 'leadTimes.productionDays', 'sender.physicalAddress', 'sender.companyName']);
  assert.equal(isReadyToSend(DEFAULT_CONFIG), false);
});

test('con faltantes isReadyToSend es falso; completa es verdadero', () => {
  assert.equal(isReadyToSend(validateConfig({})), false);
  assert.equal(isReadyToSend(complete()), true);
});

test('un valor obligatorio vuelto a null o vacío vuelve a ser faltante', () => {
  assert.deepEqual(missingFields({ ...complete(), moq: null }).map((m) => m.path), ['moq']);
  assert.deepEqual(missingFields({ ...complete(), incoterm: '  ' }).map((m) => m.path), ['incoterm']);
  assert.deepEqual(missingFields({ ...complete(), markets: [] }).map((m) => m.path), ['markets']);
});

test('withDefaults completa lo que falta sin pisar lo guardado', () => {
  const c = withDefaults({ moq: 500, fobRange: { min: 20 } });
  assert.equal(c.moq, 500);
  assert.deepEqual(c.fobRange, { min: 20, max: 30, currency: 'USD' });
});

test('validación: rangos y formatos', () => {
  reject({ fobRange: { min: 40, max: 30 } }, /FOB mínimo/);
  reject({ moq: 0 }, /Pedido mínimo/);
  reject({ moq: 'abc' }, /Pedido mínimo/);
  reject({ sending: { windowStart: '17:00', windowEnd: '08:00', pacingSeconds: 90 } }, /ventana/);
  reject({ sending: { windowStart: '8:00', windowEnd: '17:00', pacingSeconds: 90 } }, /HH:MM/);
  reject({ sequence: { daysBetweenSteps: [0, 3, 3, 13] } }, /crecer/);
  reject({ sequence: { daysBetweenSteps: [0, 3, 7] } }, /4 pasos/);
  reject({ warmup: { startPerDay: 50, stepPerDay: 5, maxPerDay: 40, daysPerStep: 3 } }, /inicio/);
  reject({ funnelReference: { reply: 1.5 } }, /embudo/);
  reject({ markets: [] }, /Mercados/);
  reject({ markets: [{ code: 'US', name: 'A', language: 'en', phase: 1 }, { code: 'US', name: 'B', language: 'en', phase: 1 }] }, /repetido/);
  reject({ markets: [{ code: 'FR', name: 'Francia', language: 'fr', phase: 2 }] }, /idioma/);
});

test('una frase de ventaja no se puede confirmar sin texto', () => {
  reject({ claims: { tariffAdvantage: { text: null, confirmed: true } } }, /sin texto/);
  const c = validateConfig({ claims: { capacity: { text: ' Frase de ejemplo ', confirmed: true } } });
  assert.deepEqual(c.claims.capacity, { text: 'Frase de ejemplo', confirmed: true });
  assert.deepEqual(c.claims.tariffAdvantage, { text: null, confirmed: false });
});

test('claves desconocidas se descartan y las listas se limpian', () => {
  const c = validateConfig({ intruso: 1, products: ['hombre', ' hombre ', 'mujer'] });
  assert.equal(c.intruso, undefined);
  assert.deepEqual(c.products, ['hombre', 'mujer']);
});
