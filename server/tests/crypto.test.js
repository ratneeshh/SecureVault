import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { test } from 'node:test';
import { createDecryptStream, createEncryptStream } from '../src/crypto/chunkCipher.js';
import { generateDek, unwrapDek, wrapDek } from '../src/crypto/envelope.js';
import { hashToken, newToken } from '../src/crypto/tokens.js';

const CS = 1024; // small chunks so tests are fast and cover boundaries
const collect = async (stream) => { const out = []; for await (const c of stream) out.push(c); return Buffer.concat(out); };
const encrypt = async (data, dek, cs = CS) => {
  const enc = createEncryptStream(dek, cs);
  Readable.from([data]).pipe(enc);
  return collect(enc);
};
const decrypt = async (ct, dek) => {
  const dec = createDecryptStream(dek);
  const p = collect(dec);
  // feed in awkward 7-byte slices to exercise buffering
  const slices = []; for (let i = 0; i < ct.length; i += 7) slices.push(ct.subarray(i, i + 7));
  await pipeline(Readable.from(slices), dec).catch(() => {});
  return p;
};
const dekOf = () => generateDek();

for (const size of [0, 1, CS - 1, CS, CS + 1, 3 * CS, 3 * CS + 5, 100_000]) {
  test(`roundtrip size=${size}`, async () => {
    const dek = dekOf(); const data = randomBytes(size);
    assert.deepEqual(await decrypt(await encrypt(data, dek), dek), data);
  });
}

test('ciphertext differs between encryptions (random nonce prefix)', async () => {
  const dek = dekOf(); const data = randomBytes(500);
  assert.notDeepEqual(await encrypt(data, dek), await encrypt(data, dek));
});

test('wrong key fails', async () => {
  const ct = await encrypt(randomBytes(5000), dekOf());
  await assert.rejects(() => pipeline(Readable.from([ct]), createDecryptStream(dekOf()), async (s) => { for await (const _ of s); }));
});

test('single bit flip anywhere is detected', async () => {
  const dek = dekOf(); const ct = await encrypt(randomBytes(5000), dek);
  for (const pos of [0, 6, 12, 17, 100, 1500, ct.length - 1]) {
    const bad = Buffer.from(ct); bad[pos] ^= 1;
    await assert.rejects(() => pipeline(Readable.from([bad]), createDecryptStream(dek), async (s) => { for await (const _ of s); }), `pos ${pos}`);
  }
});

test('truncation (dropping final chunk, or part of it) is detected', async () => {
  const dek = dekOf(); const ct = await encrypt(randomBytes(5 * CS + 10), dek);
  const encSize = CS + 16;
  for (const cut of [ct.length - 1, ct.length - 26, 17 + 3 * encSize, 17]) {
    await assert.rejects(() => pipeline(Readable.from([ct.subarray(0, cut)]), createDecryptStream(dek), async (s) => { for await (const _ of s); }), `cut ${cut}`);
  }
});

test('chunk reordering is detected', async () => {
  const dek = dekOf(); const ct = await encrypt(randomBytes(4 * CS), dek);
  const encSize = CS + 16; const h = ct.subarray(0, 17);
  const c = (i) => ct.subarray(17 + i * encSize, 17 + (i + 1) * encSize);
  const swapped = Buffer.concat([h, c(1), c(0), c(2), c(3)]);
  await assert.rejects(() => pipeline(Readable.from([swapped]), createDecryptStream(dek), async (s) => { for await (const _ of s); }));
});

test('wrapped DEK is bound to its file/owner context', () => {
  const kek = randomBytes(32); const dek = dekOf();
  const ctx = { fileId: 'f1', ownerId: 'u1', kekVersion: 1 };
  const w = wrapDek(dek, kek, ctx);
  assert.deepEqual(unwrapDek(w, kek, ctx), dek);
  assert.throws(() => unwrapDek(w, kek, { ...ctx, fileId: 'f2' }));
  assert.throws(() => unwrapDek(w, kek, { ...ctx, ownerId: 'u2' }));
  assert.throws(() => unwrapDek(w, randomBytes(32), ctx));
});

test('tokens are unique, long, and hash deterministically', () => {
  const a = newToken(), b = newToken();
  assert.notEqual(a, b); assert.ok(a.length >= 43);
  assert.equal(hashToken(a), hashToken(a)); assert.notEqual(hashToken(a), hashToken(b));
});
