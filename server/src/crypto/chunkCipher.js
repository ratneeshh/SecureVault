// Chunked AES-256-GCM stream cipher.
//
// File layout:
//   header (17 bytes): "SVLT" | version(1) | chunkSize(4, BE) | noncePrefix(8)
//   then N chunks, each = ciphertext || 16-byte GCM tag
//
// Per chunk:
//   nonce = noncePrefix(8) || counter(4, BE)      -> unique per chunk
//   AAD   = header || counter(4) || finalFlag(1)  -> binds order, position, and "this is the last chunk"
//
// Why: every chunk is authenticated BEFORE its plaintext is released (safe streaming),
// reordering fails (counter), truncation fails (final flag), header tampering fails (AAD).
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Transform } from 'node:stream';

const MAGIC = Buffer.from('SVLT');
const VERSION = 1;
const HEADER_LEN = 17;
const TAG_LEN = 16;
export const DEFAULT_CHUNK_SIZE = 64 * 1024;
const MIN_CHUNK = 1024;
const MAX_CHUNK = 16 * 1024 * 1024;

function makeNonce(prefix, counter) {
  const n = Buffer.alloc(12);
  prefix.copy(n, 0);
  n.writeUInt32BE(counter, 8);
  return n;
}

function makeAad(header, counter, isFinal) {
  const a = Buffer.alloc(HEADER_LEN + 5);
  header.copy(a, 0);
  a.writeUInt32BE(counter, HEADER_LEN);
  a.writeUInt8(isFinal ? 1 : 0, HEADER_LEN + 4);
  return a;
}

function checkKey(key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error('DEK must be a 32-byte Buffer');
}

export function createEncryptStream(dek, chunkSize = DEFAULT_CHUNK_SIZE) {
  checkKey(dek);
  if (chunkSize < MIN_CHUNK || chunkSize > MAX_CHUNK) throw new Error('Invalid chunk size');

  const prefix = randomBytes(8);
  const header = Buffer.alloc(HEADER_LEN);
  MAGIC.copy(header, 0);
  header.writeUInt8(VERSION, 4);
  header.writeUInt32BE(chunkSize, 5);
  prefix.copy(header, 9);

  let buf = Buffer.alloc(0);
  let counter = 0;
  let started = false;

  const seal = (plain, isFinal) => {
    if (counter > 0xffffffff) throw new Error('Too many chunks');
    const c = createCipheriv('aes-256-gcm', dek, makeNonce(prefix, counter));
    c.setAAD(makeAad(header, counter, isFinal));
    const ct = Buffer.concat([c.update(plain), c.final()]);
    counter++;
    return Buffer.concat([ct, c.getAuthTag()]);
  };

  return new Transform({
    transform(chunk, _enc, cb) {
      try {
        if (!started) { this.push(header); started = true; }
        buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
        // Only emit when MORE than one chunk is buffered, so the last chunk is always held back
        // and can be flagged final in flush().
        while (buf.length > chunkSize) {
          this.push(seal(buf.subarray(0, chunkSize), false));
          buf = buf.subarray(chunkSize);
        }
        cb();
      } catch (e) { cb(e); }
    },
    flush(cb) {
      try {
        if (!started) this.push(header); // empty file
        this.push(seal(buf, true));
        cb();
      } catch (e) { cb(e); }
    },
  });
}

export function createDecryptStream(dek) {
  checkKey(dek);
  let buf = Buffer.alloc(0);
  let header = null;
  let prefix;
  let encSize;
  let counter = 0;

  const open = (enc, isFinal) => {
    if (enc.length < TAG_LEN) throw new Error('Corrupt file: truncated chunk');
    const d = createDecipheriv('aes-256-gcm', dek, makeNonce(prefix, counter));
    d.setAAD(makeAad(header, counter, isFinal));
    d.setAuthTag(enc.subarray(enc.length - TAG_LEN));
    const out = Buffer.concat([d.update(enc.subarray(0, enc.length - TAG_LEN)), d.final()]); // throws if tampered
    counter++;
    return out;
  };

  return new Transform({
    transform(chunk, _enc, cb) {
      try {
        buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
        if (!header) {
          if (buf.length < HEADER_LEN) return cb();
          header = Buffer.from(buf.subarray(0, HEADER_LEN));
          if (!header.subarray(0, 4).equals(MAGIC) || header.readUInt8(4) !== VERSION) {
            throw new Error('Unsupported or corrupt file header');
          }
          const chunkSize = header.readUInt32BE(5);
          if (chunkSize < MIN_CHUNK || chunkSize > MAX_CHUNK) throw new Error('Corrupt file header');
          prefix = header.subarray(9, 17);
          encSize = chunkSize + TAG_LEN;
          buf = buf.subarray(HEADER_LEN);
        }
        while (buf.length > encSize) {
          this.push(open(buf.subarray(0, encSize), false));
          buf = buf.subarray(encSize);
        }
        cb();
      } catch (e) { cb(e); }
    },
    flush(cb) {
      try {
        if (!header) throw new Error('Corrupt file: missing header');
        this.push(open(buf, true));
        cb();
      } catch (e) { cb(e); }
    },
  });
}
