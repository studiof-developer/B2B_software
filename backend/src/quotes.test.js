import test from 'node:test';
import assert from 'node:assert/strict';
import { canMove, quoteTotal, quoteWarnings, stageAfterQuote } from './quotes.js';

test('transiciones de estado', () => {
  assert.equal(canMove('borrador', 'enviada'), true);
  assert.equal(canMove('borrador', 'aceptada'), false);
  assert.equal(canMove('enviada', 'rechazada'), true);
  assert.equal(canMove('aceptada', 'borrador'), false);
});

test('avisos según la configuración y sin config no avisa', () => {
  const cfg = { moq: 300, fobRange: { min: 18, max: 30 }, incoterm: 'FOB' };
  assert.deepEqual(quoteWarnings({ quantity: 500, unitPrice: 20, incoterm: 'FOB' }, cfg), []);
  assert.equal(quoteWarnings({ quantity: 100, unitPrice: 20, incoterm: 'FOB' }, cfg).length, 1);
  assert.match(quoteWarnings({ quantity: 500, unitPrice: 10, incoterm: 'FOB' }, cfg)[0], /por debajo/);
  assert.match(quoteWarnings({ quantity: 500, unitPrice: 40, incoterm: 'CIF' }, cfg).join('|'), /por encima.*Incoterm/);
  assert.deepEqual(quoteWarnings({ quantity: 1, unitPrice: 1, incoterm: 'X' }, { moq: null, fobRange: {} }), []);
});

test('la etapa solo avanza', () => {
  assert.equal(stageAfterQuote('contactado', 'enviada'), 'cotizando');
  assert.equal(stageAfterQuote('cotizando', 'aceptada'), 'pedido_prueba');
  assert.equal(stageAfterQuote('cliente', 'enviada'), 'cliente');
  assert.equal(stageAfterQuote('descartado', 'aceptada'), 'descartado');
  assert.equal(stageAfterQuote('cotizando', 'rechazada'), 'cotizando');
});

test('total redondeado', () => assert.equal(quoteTotal({ quantity: 333, unitPrice: 19.995 }), 6658.34));
