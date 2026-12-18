import { pipeline } from 'node:stream';
import { createDecryptStream } from '../../crypto/chunkCipher.js';
import { unwrapDek } from '../../crypto/envelope.js';
import { getKek } from '../../crypto/keys.js';
import { storage } from '../../storage/index.js';

// Streams a decrypted file to the response. Each 64 KB chunk is authenticated before it is released.
// On any failure mid-stream we destroy the connection instead of finishing "successfully".
export function streamDecrypted(res, file) {
  const dek = unwrapDek(file.wrappedDek, getKek(file.kekVersion), {
    fileId: file._id.toString(),
    ownerId: file.ownerId.toString(),
    kekVersion: file.kekVersion,
  });

  res.setHeader('Content-Type', 'application/octet-stream'); // never trust/echo a MIME type
  res.setHeader('Content-Length', file.size);                 // truncated delivery => visibly incomplete
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.originalName)}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');

  pipeline(storage.createReadStream(file.storageKey), createDecryptStream(dek), res, (err) => {
    dek.fill(0);
    if (err) {
      console.error('stream failed:', err.message);
      res.destroy(err);
    }
  });
}
