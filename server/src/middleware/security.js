import rateLimit from 'express-rate-limit';
import { HttpError } from './errors.js';

// Cookies are SameSite=Strict, and we additionally require a custom header on state-changing
// requests (cross-site forms can't set it; cross-origin fetches need CORS approval).
export function csrfGuard(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-requested-with') !== 'SecureVault') return next(new HttpError(403, 'Missing CSRF header'));
  next();
}

const limiter = (windowMin, max) => rateLimit({
  windowMs: windowMin * 60 * 1000,
  limit: max * (process.env.NODE_ENV === 'test' ? 1000 : 1),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, try again later' },
});

export const authLimiter = limiter(15, 20);
export const shareLimiter = limiter(15, 30);
export const apiLimiter = limiter(1, 120);
