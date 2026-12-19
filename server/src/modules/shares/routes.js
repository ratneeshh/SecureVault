import argon2 from 'argon2';
import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { requireAuth } from '../../middleware/auth.js';
import { ah, HttpError, parse } from '../../middleware/errors.js';
import { shareLimiter } from '../../middleware/security.js';
import { hashToken, newToken } from '../../crypto/tokens.js';
import { File, Share } from '../../models/index.js';
import { logActivity } from '../activity/log.js';
import { streamDecrypted } from '../files/streamFile.js';

// ---------- owner routes (/api/shares) ----------
export const ownerRouter = Router();
ownerRouter.use(requireAuth);

const createSchema = z.object({
  fileId: z.string().refine((v) => mongoose.isValidObjectId(v), 'Invalid fileId'),
  expiresInHours: z.number().int().min(1).max(24 * 30),
  maxDownloads: z.number().int().min(1).max(100),
  password: z.string().min(6).max(128).optional(),
});

ownerRouter.post('/', ah(async (req, res) => {
  const body = parse(createSchema, req.body);
  const file = await File.findOne({ _id: body.fileId, ownerId: req.user._id });
  if (!file) throw new HttpError(404, 'File not found');

  const token = newToken();
  const share = await Share.create({
    fileId: file._id,
    ownerId: req.user._id,
    tokenHash: hashToken(token), // raw token is never stored
    passwordHash: body.password ? await argon2.hash(body.password, { type: argon2.argon2id }) : null,
    expiresAt: new Date(Date.now() + body.expiresInHours * 3600_000),
    maxDownloads: body.maxDownloads,
  });
  await logActivity(req, 'SHARE_CREATED', { fileId: file._id, shareId: share._id });
  // The only time the raw token is ever shown.
  res.status(201).json({
    id: share._id,
    url: `${env.CLIENT_ORIGIN}/s/${token}`,
    expiresAt: share.expiresAt,
    maxDownloads: share.maxDownloads,
    passwordProtected: !!share.passwordHash,
  });
}));

ownerRouter.get('/', ah(async (req, res) => {
  const shares = await Share.find({ ownerId: req.user._id }).sort({ createdAt: -1 });
  res.json({
    shares: shares.map((s) => ({
      id: s._id, fileId: s.fileId, expiresAt: s.expiresAt, maxDownloads: s.maxDownloads,
      downloadCount: s.downloadCount, revoked: !!s.revokedAt, passwordProtected: !!s.passwordHash,
    })),
  });
}));

ownerRouter.delete('/:id', ah(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(404, 'Not found');
  const share = await Share.findOneAndUpdate(
    { _id: req.params.id, ownerId: req.user._id, revokedAt: null },
    { revokedAt: new Date() },
  );
  if (!share) throw new HttpError(404, 'Not found');
  await logActivity(req, 'SHARE_REVOKED', { fileId: share.fileId, shareId: share._id });
  res.json({ ok: true });
}));

// ---------- public routes (/api/s) ----------
export const publicRouter = Router();
publicRouter.use(shareLimiter);

// Identical error for unknown / expired / revoked / exhausted so link state isn't leaked.
const NOT_FOUND = () => new HttpError(404, 'Link not found or no longer valid');

async function findUsableShare(token) {
  if (typeof token !== 'string' || token.length > 100) return null;
  const share = await Share.findOne({ tokenHash: hashToken(token) });
  if (!share || share.revokedAt || share.expiresAt <= new Date() || share.downloadCount >= share.maxDownloads) return null;
  return share;
}

publicRouter.get('/:token/meta', ah(async (req, res) => {
  const share = await findUsableShare(req.params.token);
  if (!share) throw NOT_FOUND();
  const file = await File.findById(share.fileId);
  if (!file) throw NOT_FOUND();
  res.json({
    fileName: file.originalName,
    size: file.size,
    passwordRequired: !!share.passwordHash,
    expiresAt: share.expiresAt,
    remainingDownloads: share.maxDownloads - share.downloadCount,
  });
}));

const dlSchema = z.object({ password: z.string().max(128).optional() });

publicRouter.post('/:token/download', ah(async (req, res) => {
  const { password } = parse(dlSchema, req.body ?? {});
  const share = await findUsableShare(req.params.token);
  if (!share) throw NOT_FOUND();

  if (share.passwordHash) {
    const ok = password && (await argon2.verify(share.passwordHash, password));
    if (!ok) {
      await logActivity(req, 'SHARE_BAD_PASSWORD', { shareId: share._id, fileId: share.fileId, ownerId: share.ownerId });
      throw new HttpError(401, 'Incorrect password');
    }
  }

  // ATOMIC: check-and-increment in one DB operation, so 20 parallel requests can't exceed the cap.
  const claimed = await Share.findOneAndUpdate(
    {
      _id: share._id,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
      $expr: { $lt: ['$downloadCount', '$maxDownloads'] },
    },
    { $inc: { downloadCount: 1 } },
  );
  if (!claimed) throw NOT_FOUND();

  const file = await File.findById(share.fileId);
  if (!file) throw NOT_FOUND();
  await logActivity(req, 'SHARE_DOWNLOADED', { shareId: share._id, fileId: file._id, ownerId: share.ownerId });
  await streamDecrypted(res, file);
}));
