import { createHash, randomBytes } from 'node:crypto';

// 256-bit random token (URL-safe). Give this to the user once; store only the hash.
export const newToken = () => randomBytes(32).toString('base64url');
export const hashToken = (t) => createHash('sha256').update(t).digest('hex');
