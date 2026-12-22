import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visibleTabs, canOpen } from './nav.js';

test('cada rol ve solo sus pantallas', () => {
  assert.deepEqual(visibleTabs('admin').map((t) => t.key), ['inicio', 'pipeline', 'importadores', 'contactos', 'secuencias', 'envios', 'respuestas', 'metricas', 'buzones', 'configuracion', 'usuarios']);
  assert.deepEqual(visibleTabs('comercial').map((t) => t.key), ['inicio', 'pipeline', 'importadores', 'contactos', 'secuencias', 'envios', 'respuestas', 'metricas']);
  assert.deepEqual(visibleTabs('lectura').map((t) => t.key), ['inicio']);
  assert.deepEqual(visibleTabs('otro'), []);
});

test('una ruta protegida no abre para un rol sin permiso', () => {
  assert.equal(canOpen('comercial', 'usuarios'), false);
  assert.equal(canOpen('admin', 'usuarios'), true);
});
