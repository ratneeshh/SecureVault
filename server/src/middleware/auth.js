import { hashToken } from '../crypto/tokens.js';
import { Session, User } from '../models/index.js';
import { ah, HttpError } from './errors.js';

export const COOKIE = 'sv_sid';

export const requireAuth = ah(async (req, _res, next) => {
  const raw = req.cookies?.[COOKIE];
  if (typeof raw !== 'string') throw new HttpError(401, 'Not authenticated');
  const session = await Session.findOne({ tokenHash: hashToken(raw), expiresAt: { $gt: new Date() } });
  if (!session) throw new HttpError(401, 'Not authenticated');
  const user = await User.findById(session.userId).select('name email');
  if (!user) throw new HttpError(401, 'Not authenticated');
  req.user = user;
  req.session = session;
  next();
});
