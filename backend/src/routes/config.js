import { Router } from 'express';
import { requireRole } from '../auth.js';
import { audit } from '../audit.js';
import { validateConfig } from '../config.js';
import { getConfig, getStatus, saveSetting } from '../settings.js';
import { rescoreAll } from '../companiesStore.js';
import { bad } from '../userRules.js';

// Se monta con requireAuth. El estado lo ve cualquier usuario; la configuración y el interruptor son solo de admin.
const router = Router();
const handle = (fn) => (req, res, next) => fn(req, res).catch((err) => (err.status ? res.status(err.status).json({ error: err.message, ...err.extra }) : next(err)));
const admin = requireRole('admin');

router.get('/status', handle(async (req, res) => { res.json(await getStatus()); }));

router.get('/config', admin, handle(async (req, res) => { res.json(await getConfig()); }));

router.put('/config', admin, handle(async (req, res) => {
  const next = validateConfig(req.body);
  const before = await getConfig();
  await saveSetting('b2b_config', next, req.user.id);
  await rescoreAll(next); // partidas, pedido mínimo, rango FOB y filtro cambian el puntaje de las empresas
  await audit(req.user, 'config_modificada', { antes: before, despues: next });
  res.json({ config: next, status: await getStatus() });
}));

// Encender exige configuración completa; apagar siempre se permite.
router.put('/enabled', admin, handle(async (req, res) => {
  if (typeof req.body?.enabled !== 'boolean') throw bad('Falta enabled (true o false)');
  const before = await getStatus();
  if (req.body.enabled && !before.ready) {
    throw Object.assign(new Error('No se puede encender: faltan parámetros por completar'), { status: 409, extra: { missing: before.missing } });
  }
  await saveSetting('b2b_enabled', req.body.enabled, req.user.id);
  await audit(req.user, 'envio_encendido_apagado', { antes: before.enabled, despues: req.body.enabled });
  res.json(await getStatus());
}));

export default router;
