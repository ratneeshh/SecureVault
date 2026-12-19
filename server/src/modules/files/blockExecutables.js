import { Transform } from 'node:stream';

// Rejects native executables by their magic bytes (not by file name or the client's MIME type).
// This is a deliberately small denylist, not full content validation.
export class BlockedTypeError extends Error {
  constructor(kind) {
    super(`Uploading ${kind} files is not allowed`);
    this.code = 'BLOCKED_TYPE';
    this.kind = kind;
  }
}

const MACHO = new Set([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe]);

export function detectBlocked(head) {
  if (head.length >= 2 && head[0] === 0x4d && head[1] === 0x5a) return 'Windows executable';
  if (head.length >= 4) {
    const w = head.readUInt32BE(0);
    if (w === 0x7f454c46) return 'Linux executable';
    if (MACHO.has(w)) return 'macOS executable';
  }
  return null;
}

// Holds the first few bytes, checks them, then passes everything through unchanged.
export function createExecutableBlocker() {
  let head = Buffer.alloc(0);
  let checked = false;
  return new Transform({
    transform(chunk, _enc, cb) {
      if (checked) return cb(null, chunk);
      head = Buffer.concat([head, chunk]);
      if (head.length < 4) return cb();
      checked = true;
      const bad = detectBlocked(head);
      if (bad) return cb(new BlockedTypeError(bad));
      const out = head; head = null;
      cb(null, out);
    },
    flush(cb) {
      if (!checked) {
        const bad = detectBlocked(head);
        if (bad) return cb(new BlockedTypeError(bad));
        if (head.length) this.push(head);
      }
      cb();
    },
  });
}
