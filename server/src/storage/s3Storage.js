import { DeleteObjectCommand, GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { PassThrough } from 'node:stream';
import { pipeline } from 'node:stream/promises';

// S3-compatible storage (Cloudflare R2, AWS S3, MinIO). Same interface as LocalStorage.
// Uploads are streamed as multipart, so a file is never held whole in memory.
export class S3Storage {
  constructor({ bucket, region, endpoint, accessKeyId, secretAccessKey, forcePathStyle }) {
    this.bucket = bucket;
    this.client = new S3Client({
      region,
      endpoint,
      forcePathStyle,
      credentials: { accessKeyId, secretAccessKey },
      // Newer SDK versions add checksum headers that R2 and some other S3-compatible stores reject.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }

  #k(key) {
    if (!/^[a-f0-9-]{36}$/.test(key)) throw new Error('Invalid storage key');
    return key;
  }

  async put(key, ...streams) {
    this.#k(key);
    const body = new PassThrough();
    const upload = new Upload({
      client: this.client,
      params: { Bucket: this.bucket, Key: key, Body: body },
      queueSize: 2,
      partSize: 8 * 1024 * 1024,
      leavePartsOnError: false,
    });
    const done = upload.done();
    done.catch(() => {}); // the real handling is the Promise.all below
    try {
      await Promise.all([pipeline(...streams, body), done]);
    } catch (e) {
      await upload.abort().catch(() => {});
      await this.delete(key).catch(() => {});
      throw e;
    }
  }

  async openRead(key) {
    const out = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: this.#k(key) }));
    return out.Body; // a Node Readable
  }

  async delete(key) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: this.#k(key) }));
  }
}
