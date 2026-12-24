// Storage adapter contract tests. Always runs against LocalStorage.
// Runs against S3Storage too when S3_TEST_ENDPOINT / S3_TEST_BUCKET / S3_TEST_ACCESS_KEY / S3_TEST_SECRET_KEY are set
// (for example a local MinIO server or a throwaway R2 bucket).
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { after, before, describe, test } from 'node:test';
import { LocalStorage } from '../src/storage/localStorage.js';

const collect = async (s) => { const out = []; for await (const c of s) out.push(c); return Buffer.concat(out); };
const exists = async (st, key) => { try { await collect(await st.openRead(key)); return true; } catch { return false; } };

const adapters = [];
const tmp = await mkdtemp(path.join(os.tmpdir(), 'sv-storage-'));
adapters.push({ name: 'local', make: async () => new LocalStorage(tmp) });

if (process.env.S3_TEST_ENDPOINT) {
  adapters.push({
    name: 's3',
    make: async () => {
      const { S3Storage } = await import('../src/storage/s3Storage.js');
      const { CreateBucketCommand } = await import('@aws-sdk/client-s3');
      const st = new S3Storage({
        bucket: process.env.S3_TEST_BUCKET,
        region: process.env.S3_TEST_REGION || 'us-east-1',
        endpoint: process.env.S3_TEST_ENDPOINT,
        accessKeyId: process.env.S3_TEST_ACCESS_KEY,
        secretAccessKey: process.env.S3_TEST_SECRET_KEY,
        forcePathStyle: true,
      });
      await st.client.send(new CreateBucketCommand({ Bucket: st.bucket })).catch(() => {});
      return st;
    },
  });
}

after(() => rm(tmp, { recursive: true, force: true }));

for (const { name, make } of adapters) {
  describe(`storage adapter: ${name}`, () => {
    let st;
    before(async () => { st = await make(); });

    test('put then openRead returns the same bytes', async () => {
      const key = randomUUID(); const data = randomBytes(100_000);
      await st.put(key, Readable.from([data]));
      assert.deepEqual(await collect(await st.openRead(key)), data);
      await st.delete(key);
    });

    test('large multi-part streaming upload (20 MB) roundtrips', async () => {
      const key = randomUUID();
      const parts = Array.from({ length: 20 }, () => randomBytes(1024 * 1024));
      await st.put(key, Readable.from(parts));
      assert.deepEqual(await collect(await st.openRead(key)), Buffer.concat(parts));
      await st.delete(key);
    });

    test('empty object roundtrips', async () => {
      const key = randomUUID();
      await st.put(key, Readable.from([]));
      assert.equal((await collect(await st.openRead(key))).length, 0);
      await st.delete(key);
    });

    test('delete removes the object and is safe to repeat', async () => {
      const key = randomUUID();
      await st.put(key, Readable.from([Buffer.from('x')]));
      await st.delete(key);
      assert.equal(await exists(st, key), false);
      await st.delete(key); // no throw
    });

    test('reading a missing key rejects', async () => {
      await assert.rejects(() => st.openRead(randomUUID()));
    });

    test('a failing source stream rejects and leaves no object behind', async () => {
      const key = randomUUID();
      async function* broken() { yield Buffer.from('partial'); throw new Error('boom'); }
      await assert.rejects(() => st.put(key, Readable.from(broken())), /boom/);
      assert.equal(await exists(st, key), false);
    });

    test('path-traversal style keys are rejected', async () => {
      for (const bad of ['../etc/passwd', 'a/b', '', 'x'.repeat(36), '..']) {
        await assert.rejects(async () => { await st.put(bad, Readable.from([Buffer.from('x')])); });
        await assert.rejects(() => st.openRead(bad));
      }
    });
  });
}
