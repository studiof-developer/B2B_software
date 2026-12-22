import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import authRouter from './routes/auth.js';
import usersRouter from './routes/users.js';
import configRouter from './routes/config.js';
import importsRouter from './routes/imports.js';
import companiesRouter from './routes/companies.js';
import contactsRouter from './routes/contacts.js';
import mailboxesRouter from './routes/mailboxes.js';
import enrollmentsRouter from './routes/enrollments.js';
import unsubscribeRouter from './routes/unsubscribe.js';
import repliesRouter from './routes/replies.js';
import quotesRouter from './routes/quotes.js';
import activitiesRouter from './routes/activities.js';
import pipelineRouter from './routes/pipeline.js';
import metricsRouter from './routes/metrics.js';
import dashboardRouter from './routes/dashboard.js';
import sequencesRouter from './routes/sequences.js';
import firstLinesRouter from './routes/firstLines.js';
import { requireAuth, requireRole } from './auth.js';
import { securityHeaders } from './security.js';
import { createLimiter } from './rateLimit.js';
import { pool } from './db.js';

// Se separa de index.js para que las pruebas levanten la app sin migrar ni arrancar trabajadores.
export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // detrás de nginx/Traefik; sin esto req.ip sería el del proxy y el límite sería global
  app.use(securityHeaders);
  app.use(cors({ origin: process.env.FRONTEND_ORIGIN || 'http://localhost:5173', credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // Salud para Docker y el balanceador: comprueba la base, no devuelve detalles.
  app.get('/api/health', async (req, res) => {
    try { await pool.query('SELECT 1'); res.json({ ok: true }); } catch { res.status(503).json({ ok: false }); }
  });

  // Registro de accesos: método, ruta SIN parámetros (pueden llevar buscadores o tokens), estado y duración. Nunca cuerpos ni cookies.
  app.use((req, res, next) => {
    if (req.path === '/api/health') return next();
    const t = Date.now(); const path = req.originalUrl.split('?')[0]; // se fija ahora: los routers cambian req.path al montar
    res.on('finish', () => console.log(JSON.stringify({ t: new Date().toISOString(), m: req.method, p: path.replace(/\/unsubscribe\/[^/]+/, '/unsubscribe/:token'), s: res.statusCode, ms: Date.now() - t })));
    next();
  });

  // Límite general por IP (la autenticación y las bajas tienen el suyo, más estricto).
  // shortcut: en memoria de un solo proceso, pasar a Postgres/Redis si hay varias instancias.
  const general = createLimiter({ max: Number(process.env.API_RATE_LIMIT) || 600, windowMs: 60_000 });
  app.use('/api', (req, res, next) => {
    if (req.path === '/health') return next();
    if (general.blocked(req.ip)) return res.status(429).json({ error: 'Demasiadas solicitudes. Espera un momento.' });
    general.fail(req.ip);
    next();
  });
  app.use('/api/auth', authRouter);
  app.use('/api/unsubscribe', unsubscribeRouter); // público a propósito: el enlace del correo no tiene sesión
  app.use('/api/users', requireAuth, requireRole('admin'), usersRouter);
  app.use('/api/imports', requireAuth, importsRouter);
  app.use('/api/companies', requireAuth, requireRole('admin', 'comercial'), companiesRouter);
  app.use('/api/contacts', requireAuth, requireRole('admin', 'comercial'), contactsRouter);
  app.use('/api/mailboxes', requireAuth, requireRole('admin'), mailboxesRouter);
  app.use('/api/enrollments', requireAuth, requireRole('admin', 'comercial'), enrollmentsRouter);
  app.use('/api/quotes', requireAuth, requireRole('admin', 'comercial'), quotesRouter);
  app.use('/api/activities', requireAuth, requireRole('admin', 'comercial'), activitiesRouter);
  app.use('/api/metrics', requireAuth, requireRole('admin', 'comercial'), metricsRouter);
  app.use('/api/pipeline', requireAuth, requireRole('admin', 'comercial'), pipelineRouter);
  app.use('/api/replies', requireAuth, requireRole('admin', 'comercial'), repliesRouter);
  app.use('/api/dashboard', requireAuth, dashboardRouter);
  app.use('/api/sequences', requireAuth, requireRole('admin', 'comercial'), sequencesRouter);
  app.use('/api/first-lines', requireAuth, requireRole('admin', 'comercial'), firstLinesRouter);
  app.use('/api', requireAuth, configRouter); // /status, /config, /enabled

  app.use((req, res) => res.status(404).json({ error: 'No encontrado' }));
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    console.error(err);
    res.status(500).json({ error: 'Error interno' }); // sin detalles hacia afuera
  });
  return app;
}
