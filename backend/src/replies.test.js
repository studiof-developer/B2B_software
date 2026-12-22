import test from 'node:test';
import assert from 'node:assert/strict';
import { bounceInfo, isAutoReply, referencedIds, ruleCategory, stripQuoted } from './replies.js';

test('stripQuoted quita citas y firmas de historial', () => {
  const t = 'Hola, me interesa.\nManden precios.\n\nOn Mon, 1 Jun 2026, Luis <l@x.test> wrote:\n> Pedido mínimo 300\n> saludos';
  assert.equal(stripQuoted(t), 'Hola, me interesa.\nManden precios.');
  assert.equal(stripQuoted('Gracias\n> citado\nfin'), 'Gracias\nfin');
  assert.equal(stripQuoted('Sí.\n\nEl lun, 1 jun 2026, Luis escribió:\n> hola'), 'Sí.');
  assert.equal(stripQuoted(null), '');
});

test('respuestas automáticas', () => {
  assert.equal(isAutoReply({ headers: { 'auto-submitted': 'auto-replied' }, subject: 'Re: x' }), true);
  assert.equal(isAutoReply({ headers: { 'auto-submitted': 'no' }, subject: 'Re: x' }), false);
  assert.equal(isAutoReply({ headers: { precedence: 'bulk' }, subject: 'x' }), true);
  assert.equal(isAutoReply({ headers: {}, subject: 'Fuera de la oficina: vuelvo el lunes' }), true);
  assert.equal(isAutoReply({ headers: {}, subject: 'Re: Hola' }), false);
});

test('rebotes: duro, temporal y no-rebote', () => {
  const hard = bounceInfo({ from: 'MAILER-DAEMON@mx.test', subject: 'Undelivered Mail', text: 'Final-Recipient: rfc822; Nadie@Zeta-Textil.test\nStatus: 5.1.1\nuser unknown' });
  assert.deepEqual(hard, { recipient: 'nadie@zeta-textil.test', hard: true });
  const soft = bounceInfo({ from: 'postmaster@mx.test', subject: 'Delivery Status Notification', text: 'Final-Recipient: rfc822; a@b.test\nStatus: 4.2.2\nmailbox full' });
  assert.equal(soft.hard, false);
  assert.equal(bounceInfo({ from: 'ana@zeta.test', subject: 'Re: Hola', text: 'gracias', contentType: 'text/plain' }), null);
});

test('petición de baja y referencias', () => {
  for (const t of ['Please unsubscribe me', 'Por favor déjenme de escribir. Quiero darme de baja', 'Não me envie mais e-mails', 'remove me from your list']) assert.equal(ruleCategory(t), 'baja', t);
  assert.equal(ruleCategory('Me interesa, ¿tienen precios?'), null);
  assert.deepEqual(referencedIds({ inReplyTo: '<a@x>', references: ['<b@x>', '<a@x>'] }), ['<a@x>', '<b@x>']);
  assert.deepEqual(referencedIds({}), []);
});
