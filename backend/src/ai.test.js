import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPrompt, cleanLine, generateFirstLine } from './ai.js';
import { DEFAULT_CONFIG } from './config.js';

const contact = { language: 'es', country: 'MX', title: 'Gerente de Compras' };
const company = { name: 'Zeta Textil S.A.', hsCodes: ['6203.42'], shipments: 12, lastShipment: '2026-03-01' };
const fake = (reply) => ({ messages: { create: async (req) => { fake.last = req; return reply; } } });
const text = (t) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: t }] });

test('el prompt lleva solo datos conocidos y el idioma del contacto', () => {
  const { system, user } = buildPrompt({ contact, company, config: DEFAULT_CONFIG });
  assert.match(system, /español/);
  assert.match(user, /Zeta Textil S\.A\./);
  assert.match(user, /6203\.42/);
  assert.match(user, /Embarques registrados en aduana: 12/);
  assert.ok(!/precio|FOB/i.test(user)); // ningún dato comercial viaja a la IA
  assert.ok(!user.includes('@')); // ni correos
  assert.ok(!buildPrompt({ contact, company: null, config: DEFAULT_CONFIG }).user.includes('Embarques'));
});

test('cleanLine descarta lo que no sirve', () => {
  assert.equal(cleanLine('  "Vi que Zeta Textil importa drill desde hace meses."\nOtra cosa'), 'Vi que Zeta Textil importa drill desde hace meses.');
  assert.equal(cleanLine('NINGUNA'), null);
  assert.equal(cleanLine('Hola'), null);
  assert.equal(cleanLine('x'.repeat(301)), null);
  assert.equal(cleanLine('Con arancel 0 % tendrían mejor margen en sus pedidos.'), null);
  assert.equal(cleanLine(''), null);
});

test('generateFirstLine: éxito, sin datos y rechazo', async () => {
  const ok = fake(text('Vi que Zeta Textil importa pantalón drill con regularidad.'));
  const r = await generateFirstLine({ client: ok, contact, company, config: DEFAULT_CONFIG, model: 'm-test' });
  assert.deepEqual([r.text, r.model], ['Vi que Zeta Textil importa pantalón drill con regularidad.', 'm-test']);
  assert.equal(fake.last.model, 'm-test');
  assert.equal(fake.last.output_config.effort, 'low');
  assert.equal((await generateFirstLine({ client: fake(text('NINGUNA')), contact, company, config: DEFAULT_CONFIG })).text, null);
  const ref = await generateFirstLine({ client: fake({ stop_reason: 'refusal', content: [] }), contact, company, config: DEFAULT_CONFIG });
  assert.match(ref.reason, /rechazó/);
});
