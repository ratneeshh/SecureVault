import argon2 from 'argon2';
import { Router } from 'express';
import { z } from 'zod';
import { COOKIE, requireAuth } from '../../middleware/auth.js';
import { ah, HttpError, parse } from '../../middleware/errors.js';
import { authLimiter } from '../../middleware/security.js';
import { env } from '../../config/env.js';
import { hashToken, newToken } from '../../crypto/tokens.js';
import { Session, User } from '../../models/index.js';
import { logActivity } from '../activity/log.js';

const r = Router();
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;

const registerSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(10, 'Password must be at least 10 characters').max(128),
});
const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(128),
});

// Used to equalise timing when the email doesn't exist.
const dummyHash = await argon2.hash('dummy-password', { type: argon2.argon2id });

async function startSession(req, res, userId) {
  const token = newToken();
  await Session.create({
    tokenHash: hashToken(token),
    userId,
    expiresAt: new Date(Date.now() + SESSION_MS),
    ip: req.ip,
    userAgent: req.get('user-agent')?.slice(0, 200),
  });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'strict',
    maxAge: SESSION_MS,
    path: '/',
  });
}

r.post('/register', authLimiter, ah(async (req, res) => {
  const { name, email, password } = parse(registerSchema, req.body);
  if (await User.exists({ email })) throw new HttpError(409, 'Email already registered');
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  const user = await User.create({ name, email, passwordHash });
  await startSession(req, res, user._id);
  req.user = user;
  await logActivity(req, 'USER_REGISTERED');
  res.status(201).json({ user: { id: user._id, name, email } });
}));

r.post('/login', authLimiter, ah(async (req, res) => {
  const { email, password } = parse(loginSchema, req.body);
  const user = await User.findOne({ email });
  const generic = new HttpError(401, 'Invalid email or password');

  if (!user) { await argon2.verify(dummyHash, password); throw generic; }
  if (user.lockUntil && user.lockUntil > new Date()) throw new HttpError(429, 'Account temporarily locked');

  const ok = await argon2.verify(user.passwordHash, password);
  if (!ok) {
    user.failedLogins += 1;
    if (user.failedLogins >= MAX_FAILS) { user.lockUntil = new Date(Date.now() + LOCK_MS); user.failedLogins = 0; }
    await user.save();
    req.user = user;
    await logActivity(req, 'LOGIN_FAILED');
    throw generic;
  }
  user.failedLogins = 0; user.lockUntil = null; await user.save();
  await startSession(req, res, user._id);
  req.user = user;
  await logActivity(req, 'LOGIN_SUCCESS');
  res.json({ user: { id: user._id, name: user.name, email: user.email } });
}));

r.post('/logout', requireAuth, ah(async (req, res) => {
  await Session.deleteOne({ _id: req.session._id });
  await logActivity(req, 'LOGOUT');
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
}));

r.get('/me', requireAuth, (req, res) => {
  res.json({ user: { id: req.user._id, name: req.user.name, email: req.user.email } });
});

export default r;
