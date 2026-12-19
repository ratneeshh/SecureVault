import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import path from 'node:path';
import { env } from './config/env.js';
import { errorHandler } from './middleware/errors.js';
import { apiLimiter, csrfGuard } from './middleware/security.js';
import activityRoutes from './modules/activity/routes.js';
import authRoutes from './modules/auth/routes.js';
import fileRoutes from './modules/files/routes.js';
import { ownerRouter as shareOwnerRoutes, publicRouter as sharePublicRoutes } from './modules/shares/routes.js';

export const app = express();
app.set('trust proxy', 1); // behind Render/Fly proxy; needed for correct req.ip in rate limits/logs

app.use(helmet());
app.use(cors({ origin: env.CLIENT_ORIGIN, credentials: true }));
app.use(cookieParser());
app.use(express.json({ limit: '10kb' }));
app.use('/api', apiLimiter, csrfGuard);

app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.use('/api/auth', authRoutes);
app.use('/api/files', fileRoutes);
app.use('/api/shares', shareOwnerRoutes);
app.use('/api/s', sharePublicRoutes);
app.use('/api/activity', activityRoutes);

// Unknown API paths always get JSON, never the SPA page.
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

// Production: serve the built React app from the same origin as the API.
if (env.SERVE_CLIENT_DIR) {
  const dir = path.resolve(env.SERVE_CLIENT_DIR);
  app.use(express.static(dir, {
    index: false,
    maxAge: '1h',
    setHeaders: (res, p) => { if (p.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache'); },
  }));
  app.get('*', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(dir, 'index.html'));
  });
}

app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
app.use(errorHandler);
