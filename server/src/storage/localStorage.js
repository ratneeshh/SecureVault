import { createWriteStream } from 'node:fs';
import { mkdir, open, rm } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

// Storage interface (shared with S3Storage):
//   put(key, ...streams)  pipe streams into storage; rejects on any failure
//   openRead(key)         resolves to a Readable (rejects if the object is missing)
//   delete(key)           removes the object; no error if it is already gone
export class LocalStorage {
  constructor(dir) { this.dir = path.resolve(dir); }

  #p(key) {
    if (!/^[a-f0-9-]{36}$/.test(key)) throw new Error('Invalid storage key');
    return path.join(this.dir, key);
  }

  async put(key, ...streams) {
    const p = this.#p(key);
    await mkdir(this.dir, { recursive: true });
    try {
      await pipeline(...streams, createWriteStream(p, { flags: 'wx' }));
    } catch (e) {
      await rm(p, { force: true }); // never leave a partial blob
      throw e;
    }
  }

  async openRead(key) {
    const fh = await open(this.#p(key), 'r');
    return fh.createReadStream();
  }

  async delete(key) { await rm(this.#p(key), { force: true }); }
}
