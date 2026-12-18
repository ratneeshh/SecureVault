import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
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

app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
app.use(errorHandler);
