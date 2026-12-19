import busboy from 'busboy';
import { Router } from 'express';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { Transform } from 'node:stream';
import { env } from '../../config/env.js';
import { requireAuth } from '../../middleware/auth.js';
import { ah, HttpError } from '../../middleware/errors.js';
import { createEncryptStream } from '../../crypto/chunkCipher.js';
import { generateDek, wrapDek } from '../../crypto/envelope.js';
import { getKek } from '../../crypto/keys.js';
import { File, Share } from '../../models/index.js';
import { storage } from '../../storage/index.js';
import { logActivity } from '../activity/log.js';
import { createExecutableBlocker } from './blockExecutables.js';
import { streamDecrypted } from './streamFile.js';

const r = Router();
r.use(requireAuth);

const cleanName = (n) =>
  path.basename(String(n || 'file')).replace(/[\u0000-\u001f\u007f<>:"|?*\\/]/g, '_').slice(0, 200) || 'file';

const toDto = (f) => ({ id: f._id, name: f.originalName, size: f.size, createdAt: f.createdAt });

r.get('/', ah(async (req, res) => {
  const files = await File.find({ ownerId: req.user._id }).sort({ createdAt: -1 });
  res.json({ files: files.map(toDto) });
}));

// Upload: stream -> size limit -> encrypt in chunks -> storage. Nothing is buffered whole in memory.
async function processUpload(req, stream, info) {
  const fileId = new mongoose.Types.ObjectId();
  const storageKey = randomUUID();
  const kekVersion = env.KEK_CURRENT_VERSION;
  const dek = generateDek();
  let size = 0;
  let truncated = false;
  stream.on('limit', () => { truncated = true; });

  const counter = new Transform({
    transform(chunk, _e, cb) { size += chunk.length; cb(null, chunk); },
  });

  try {
    await storage.put(storageKey, stream, createExecutableBlocker(), counter, createEncryptStream(dek));
    if (truncated) {
      await storage.delete(storageKey);
      return { status: 413, body: { error: `File exceeds ${env.MAX_FILE_MB} MB limit` } };
    }
    const wrappedDek = wrapDek(dek, getKek(kekVersion), {
      fileId: fileId.toString(), ownerId: req.user._id.toString(), kekVersion,
    });
    const file = await File.create({
      _id: fileId, ownerId: req.user._id, originalName: cleanName(info.filename),
      storageKey, size, wrappedDek, kekVersion,
    });
    await logActivity(req, 'FILE_UPLOADED', { fileId });
    return { status: 201, body: { file: toDto(file) } };
  } catch (e) {
    await storage.delete(storageKey).catch(() => {}); // never leave partial blobs
    if (e.code === 'BLOCKED_TYPE') return { status: 415, body: { error: e.message } };
    console.error('upload failed:', e.message);
    return { status: 500, body: { error: 'Upload failed' } };
  } finally {
    dek.fill(0);
  }
}

r.post('/', (req, res, next) => {
  let bb;
  try {
    bb = busboy({ headers: req.headers, limits: { files: 1, fileSize: env.MAX_FILE_BYTES } });
  } catch { return next(new HttpError(400, 'Expected multipart/form-data')); }

  let work = null;
  bb.on('file', (_field, stream, info) => {
    if (work) return stream.resume();
    work = processUpload(req, stream, info); // never rejects
  });
  bb.on('error', next);
  bb.on('close', async () => {
    if (!work) return next(new HttpError(400, 'No file provided'));
    const out = await work;
    res.status(out.status).json(out.body);
  });
  req.pipe(bb);
});

r.get('/:id/download', ah(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(404, 'Not found');
  // Always scope by ownerId -> prevents IDOR.
  const file = await File.findOne({ _id: req.params.id, ownerId: req.user._id });
  if (!file) throw new HttpError(404, 'Not found');
  await logActivity(req, 'FILE_DOWNLOADED', { fileId: file._id });
  await streamDecrypted(res, file);
}));

r.delete('/:id', ah(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(404, 'Not found');
  const file = await File.findOneAndDelete({ _id: req.params.id, ownerId: req.user._id });
  if (!file) throw new HttpError(404, 'Not found');
  await Share.updateMany({ fileId: file._id, revokedAt: null }, { revokedAt: new Date() });
  await storage.delete(file.storageKey); // blob and wrapped DEK are both gone -> data unrecoverable
  await logActivity(req, 'FILE_DELETED', { fileId: file._id });
  res.json({ ok: true });
}));

export default r;
