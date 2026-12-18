// Envelope encryption: each file has a random DEK; the DEK is wrapped by a KEK.
// AAD binds the wrapped key to (fileId, ownerId, kekVersion) so it can't be moved to another file.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export function generateDek() {
  return randomBytes(32);
}

const aad = ({ fileId, ownerId, kekVersion }) => Buffer.from(`${fileId}:${ownerId}:${kekVersion}`);

export function wrapDek(dek, kek, ctx) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', kek, iv);
  c.setAAD(aad(ctx));
  const ct = Buffer.concat([c.update(dek), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}

export function unwrapDek(wrapped, kek, ctx) {
  const raw = Buffer.from(wrapped, 'base64');
  const d = createDecipheriv('aes-256-gcm', kek, raw.subarray(0, 12));
  d.setAAD(aad(ctx));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]);
}
