import { timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { z } from 'zod';
import { loadUser, requireRole } from './auth.js';
import { closeStaleRequests, dailyJobs, later } from './background.js';
import { config } from './config.js';
import { UserError } from './errors.js';
import { openStream } from './events.js';
import { emailIsConnected, sendQueuedEmails } from './mail.js';
import { adminRoutes } from './routes/admin.js';
import { appointmentRoutes } from './routes/appointments.js';
import { authRoutes } from './routes/auth.js';
import { doctorDeskRoutes } from './routes/doctor.js';
import { doctorRoutes } from './routes/public.js';

const KNOWN = /^\/(events|doctors|appointments|doctor|admin)(\/|$)/;
const DIST = fileURLToPath(new URL('../client/dist', import.meta.url));

const sameSecret = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function createApp(db, options) {
  const app = express();
  if (config.trustProxy) app.set('trust proxy', config.trustProxy);
  app.use(helmet());

  app.use('/api', express.json({ limit: '50kb' }), (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, loadUser(db));
  app.get('/api/config', (_req, res) => res.json({
    demo: config.demo, testPayments: config.testPayments, live: !config.hosted, emailConnected: emailIsConnected(),
  }));
  app.get('/api/cron/daily', async (req, res) => {
    if (!config.cronSecret || !sameSecret(req.get('authorization') || '', `Bearer ${config.cronSecret}`)) return res.status(404).json({ error: 'Not found.' });
    await dailyJobs(db);
    return res.json({ ok: true });
  });
  app.use('/api/auth', authRoutes(db, options));

  // Everything below is for people who are logged in.
  app.use('/api', (req, res, next) => (KNOWN.test(req.path) ? requireRole()(req, res, next) : next()));
  app.get('/api/events', openStream);
  let checkedAt = 0;
  app.use('/api', async (req, res, next) => {
    // Send emails as soon as something changes, instead of waiting for the next round.
    if (req.method !== 'GET') {
      later(async () => { await new Promise((done) => { res.once('close', done); }); await sendQueuedEmails(db); });
    }
    // The hosted site has no clock of its own, so visits keep old requests tidy.
    if (config.hosted && Date.now() - checkedAt > 60000) { checkedAt = Date.now(); await closeStaleRequests(db); }
    next();
  });
  app.use('/api/doctors', doctorRoutes(db));
  app.use('/api/appointments', appointmentRoutes(db));
  app.use('/api/doctor', doctorDeskRoutes(db));
  app.use('/api/admin', adminRoutes(db));
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

  if (existsSync(DIST)) {
    app.use(express.static(DIST));
    app.get('/{*page}', (_req, res) => res.sendFile('index.html', { root: DIST }));
  }

  app.use((err, _req, res, _next) => {
    if (err instanceof UserError) return res.status(err.status).json({ error: err.message });
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.issues[0].message });
    if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: "That request couldn't be read." });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on our side. Try again in a moment.' });
  });
  return app;
}
