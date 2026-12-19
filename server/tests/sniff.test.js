import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { test } from 'node:test';
import { BlockedTypeError, createExecutableBlocker, detectBlocked } from '../src/modules/files/blockExecutables.js';

async function run(chunks) {
  const out = [];
  await pipeline(Readable.from(chunks), createExecutableBlocker(), async (s) => { for await (const c of s) out.push(c); });
  return Buffer.concat(out);
}

test('detects Windows, Linux and macOS executables', () => {
  assert.ok(detectBlocked(Buffer.from('MZ\x90\x00')));
  assert.ok(detectBlocked(Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2])));
  assert.ok(detectBlocked(Buffer.from([0xcf, 0xfa, 0xed, 0xfe])));
  assert.ok(detectBlocked(Buffer.from([0xca, 0xfe, 0xba, 0xbe])));
});

test('does not flag ordinary content', () => {
  for (const b of [Buffer.from('%PDF-1.7'), Buffer.from('hello world'), Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.from('PK\x03\x04'), Buffer.alloc(0), Buffer.from('M')]) {
    assert.equal(detectBlocked(b), null);
  }
});

test('passes clean content through unchanged, whatever the chunking', async () => {
  const data = Buffer.concat([Buffer.from('%PDF'), randomBytes(10_000)]);
  assert.deepEqual(await run([data]), data);
  assert.deepEqual(await run(Array.from(data, (b) => Buffer.from([b]))), data); // one byte at a time
  assert.deepEqual(await run([Buffer.from('hi')]), Buffer.from('hi'));          // shorter than the check window
  assert.deepEqual(await run([]), Buffer.alloc(0));
});

test('blocks executables even when the signature is split across chunks', async () => {
  await assert.rejects(() => run([Buffer.from([0x7f]), Buffer.from([0x45]), Buffer.from([0x4c]), Buffer.from([0x46, 1, 2, 3])]), BlockedTypeError);
  await assert.rejects(() => run([Buffer.from('M'), Buffer.from('Z')]), BlockedTypeError);
});
