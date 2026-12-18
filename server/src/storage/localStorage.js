import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

// Storage interface: put(key, ...streams), createReadStream(key), delete(key).
// Swap this for an S3/R2 adapter later without touching the rest of the app.
export class LocalStorage {
  constructor(dir) { this.dir = path.resolve(dir); }

  #p(key) {
    if (!/^[a-f0-9-]{36}$/.test(key)) throw new Error('Invalid storage key');
    return path.join(this.dir, key);
  }

  async put(key, ...streams) {
    await mkdir(this.dir, { recursive: true });
    await pipeline(...streams, createWriteStream(this.#p(key), { flags: 'wx' }));
  }

  createReadStream(key) { return createReadStream(this.#p(key)); }

  async delete(key) { await rm(this.#p(key), { force: true }); }
}
