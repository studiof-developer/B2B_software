import test from 'node:test';
import assert from 'node:assert/strict';
import { PROVIDERS, providerByKey, providerOf } from './providers.js';

test('proveedores: claves únicas, puertos válidos y reconocimiento por servidor', () => {
  assert.equal(new Set(PROVIDERS.map((p) => p.key)).size, PROVIDERS.length);
  for (const p of PROVIDERS) { assert.ok(p.smtpPort > 0 && p.imapPort > 0); if (p.key !== 'custom') assert.ok(p.smtpHost && p.imapHost); }
  assert.equal(providerOf('SMTP.gmail.com'), 'gmail');
  assert.equal(providerOf('smtp.office365.com'), 'm365');
  assert.equal(providerOf('mail.mi-fabrica.test'), 'custom');
  assert.equal(providerByKey('nada').key, 'custom');
});
