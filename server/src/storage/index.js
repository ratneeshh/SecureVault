import { env } from '../config/env.js';
import { LocalStorage } from './localStorage.js';

async function create() {
  if (env.STORAGE_DRIVER === 's3') {
    const { S3Storage } = await import('./s3Storage.js');
    return new S3Storage({
      bucket: env.S3_BUCKET,
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
    });
  }
  return new LocalStorage(env.STORAGE_DIR);
}

export const storage = await create();
