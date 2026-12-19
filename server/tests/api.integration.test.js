// Integration tests: real Express app + real MongoDB (separate test database) + real files on disk.
// Needs a running MongoDB. Default: mongodb://127.0.0.1:27017/securevault_test (override with MONGO_URI_TEST).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

// ---- environment MUST be set before the app is imported ----
const STORAGE_DIR = await mkdtemp(path.join(os.tmpdir(), 'securevault-test-'));
const MONGO_URI = process.env.MONGO_URI_TEST || 'mongodb://127.0.0.1:27017/securevault_test';
Object.assign(process.env, {
  NODE_ENV: 'test',
  MONGO_URI,
  CLIENT_ORIGIN: 'http://localhost:5173',
  COOKIE_SECURE: 'false',
  STORAGE_DIR,
  MAX_FILE_MB: '1',
  KEK_CURRENT_VERSION: '1',
  KEK_V1: randomBytes(32).toString('hex'),
});

const { default: mongoose } = await import('mongoose');
const { app } = await import('../src/app.js');
const { File, Share, User } = await import('../src/models/index.js');

let server;
let base;
let n = 0;

// ---------------- helpers ----------------
async function api(method, url, { cookie, body, form, headers = {}, csrf = true } = {}) {
  const h = { ...headers };
  if (csrf) h['X-Requested-With'] = 'SecureVault';
  if (cookie) h.cookie = cookie;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  return fetch(base + url, { method, headers: h, body: payload });
}

async function registerUser() {
  const email = `user${++n}_${Date.now()}@test.com`;
  const res = await api('POST', '/api/auth/register', { body: { name: 'Test', email, password: 'supersecret123' } });
  assert.equal(res.status, 201);
  const cookie = res.headers.getSetCookie()[0].split(';')[0];
  return { email, cookie, password: 'supersecret123' };
}

async function upload(cookie, data, name = 'file.bin') {
  const form = new FormData();
  form.append('file', new Blob([data]), name);
  const res = await api('POST', '/api/files', { cookie, form });
  return { res, json: res.status === 201 ? await res.clone().json() : null };
}

async function makeShare(cookie, fileId, opts = {}) {
  const res = await api('POST', '/api/shares', {
    cookie,
    body: { fileId, expiresInHours: 1, maxDownloads: 3, ...opts },
  });
  assert.equal(res.status, 201);
  const j = await res.json();
  return { id: j.id, token: j.url.split('/s/')[1] };
}

const shareDownload = (token, password) =>
  api('POST', `/api/s/${token}/download`, { body: password ? { password } : {} });

// ---------------- lifecycle ----------------
before(async () => {
  await mongoose.connect(MONGO_URI);
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server?.closeAllConnections();
  await new Promise((r) => server.close(r));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  await rm(STORAGE_DIR, { recursive: true, force: true });
});

// ---------------- tests ----------------
describe('auth & request hardening', () => {
  test('protected routes require a session', async () => {
    for (const [m, u] of [['GET', '/api/files'], ['GET', '/api/shares'], ['GET', '/api/activity'], ['GET', '/api/auth/me']]) {
      assert.equal((await api(m, u)).status, 401, `${m} ${u}`);
    }
  });

  test('state-changing requests without the CSRF header are rejected', async () => {
    const { cookie } = await registerUser();
    const res = await api('POST', '/api/shares', { cookie, csrf: false, body: {} });
    assert.equal(res.status, 403);
  });

  test('session cookie is HttpOnly + SameSite=Strict', async () => {
    const res = await api('POST', '/api/auth/register', {
      body: { name: 'C', email: `c${Date.now()}@test.com`, password: 'supersecret123' },
    });
    const c = res.headers.getSetCookie()[0];
    assert.match(c, /HttpOnly/i);
    assert.match(c, /SameSite=Strict/i);
  });

  test('passwords are stored as Argon2id hashes, never plaintext', async () => {
    const u = await registerUser();
    const doc = await User.findOne({ email: u.email });
    assert.match(doc.passwordHash, /^\$argon2id\$/);
    assert.ok(!doc.passwordHash.includes(u.password));
  });

  test('login: generic error for bad email and bad password', async () => {
    const u = await registerUser();
    const a = await api('POST', '/api/auth/login', { body: { email: 'nobody@test.com', password: 'whatever123' } });
    const b = await api('POST', '/api/auth/login', { body: { email: u.email, password: 'wrongpassword' } });
    assert.equal(a.status, 401); assert.equal(b.status, 401);
    assert.deepEqual(await a.json(), await b.json());
  });

  test('account locks after 5 failed logins, even with the correct password', async () => {
    const u = await registerUser();
    for (let i = 0; i < 5; i++) {
      await api('POST', '/api/auth/login', { body: { email: u.email, password: 'wrongpassword' } });
    }
    const res = await api('POST', '/api/auth/login', { body: { email: u.email, password: u.password } });
    assert.equal(res.status, 429);
  });

  test('logout invalidates the session server-side', async () => {
    const u = await registerUser();
    assert.equal((await api('GET', '/api/auth/me', { cookie: u.cookie })).status, 200);
    assert.equal((await api('POST', '/api/auth/logout', { cookie: u.cookie })).status, 200);
    assert.equal((await api('GET', '/api/auth/me', { cookie: u.cookie })).status, 401);
  });
});

describe('encrypted file storage', () => {
  test('upload -> blob on disk is ciphertext -> download returns the exact original (multi-chunk)', async () => {
    const u = await registerUser();
    const plain = Buffer.concat([Buffer.from('TOP-SECRET-MARKER'), randomBytes(300_000)]);
    const { json } = await upload(u.cookie, plain, 'big.bin');
    const doc = await File.findById(json.file.id);

    const blob = await readFile(path.join(STORAGE_DIR, doc.storageKey));
    assert.ok(!blob.includes(Buffer.from('TOP-SECRET-MARKER')), 'plaintext leaked to disk');
    assert.equal(doc.storageKey.length, 36, 'storage key must be random, not the filename');

    const dl = await api('GET', `/api/files/${json.file.id}/download`, { cookie: u.cookie });
    assert.equal(dl.status, 200);
    assert.deepEqual(Buffer.from(await dl.arrayBuffer()), plain);
  });

  test('empty file roundtrips', async () => {
    const u = await registerUser();
    const { json } = await upload(u.cookie, Buffer.alloc(0), 'empty.txt');
    const dl = await api('GET', `/api/files/${json.file.id}/download`, { cookie: u.cookie });
    assert.equal((await dl.arrayBuffer()).byteLength, 0);
  });

  test('files over the size limit are rejected (413) and leave no blob behind', async () => {
    const u = await registerUser();
    const before = (await readdir(STORAGE_DIR)).length;
    const { res } = await upload(u.cookie, Buffer.alloc(1.5 * 1024 * 1024, 'a'), 'toobig.bin');
    assert.equal(res.status, 413);
    assert.equal((await readdir(STORAGE_DIR)).length, before);
  });

  test('tampered blob on disk -> download fails instead of returning bad data', async () => {
    const u = await registerUser();
    const plain = Buffer.concat([Buffer.from('DATA'), randomBytes(150_000)]);
    const { json } = await upload(u.cookie, plain);
    const doc = await File.findById(json.file.id);
    const p = path.join(STORAGE_DIR, doc.storageKey);
    const blob = await readFile(p);
    blob[blob.length - 40] ^= 0xff;                 // flip bits in the last chunk
    await writeFile(p, blob);

    let body = null;
    try {
      const dl = await api('GET', `/api/files/${json.file.id}/download`, { cookie: u.cookie });
      body = Buffer.from(await dl.arrayBuffer());
    } catch { /* connection aborted mid-stream: expected */ }
    assert.ok(body === null || !body.equals(plain), 'tampered file must never decrypt to the original');
    assert.ok(body === null || body.length < plain.length, 'no complete file may be delivered');
  });

  test('native executables are rejected by content (415) even when renamed, leaving no blob', async () => {
    const u = await registerUser();
    const before = (await readdir(STORAGE_DIR)).length;
    const samples = {
      'windows.exe': Buffer.concat([Buffer.from('MZ'), randomBytes(5000)]),
      'renamed.pdf': Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46]), randomBytes(5000)]),
      'mac.txt': Buffer.concat([Buffer.from([0xcf, 0xfa, 0xed, 0xfe]), randomBytes(5000)]),
      'tiny.exe': Buffer.from('MZ'),
    };
    for (const [name, data] of Object.entries(samples)) {
      const { res } = await upload(u.cookie, data, name);
      assert.equal(res.status, 415, name);
      await res.text();
    }
    assert.equal((await readdir(STORAGE_DIR)).length, before);
    const list = await (await api('GET', '/api/files', { cookie: u.cookie })).json();
    assert.equal(list.files.length, 0);
  });

  test('ordinary files (pdf, png, text, zip) are accepted', async () => {
    const u = await registerUser();
    const files = {
      'a.pdf': Buffer.from('%PDF-1.7\n...'),
      'b.png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]),
      'c.txt': Buffer.from('hello'),
      'd.zip': Buffer.from([0x50, 0x4b, 0x03, 0x04, 9, 9, 9]),
      'e.txt': Buffer.from('a'),
    };
    for (const [name, data] of Object.entries(files)) {
      const { res } = await upload(u.cookie, data, name);
      assert.equal(res.status, 201, name);
      await res.text();
    }
  });

  test('file names are sanitised', async () => {
    const u = await registerUser();
    const { json } = await upload(u.cookie, Buffer.from('x'), '../../etc/pass"wd');
    assert.ok(!json.file.name.includes('/') && !json.file.name.includes('"'));
  });

  test('deleting a file removes the blob and kills its share links', async () => {
    const u = await registerUser();
    const { json } = await upload(u.cookie, Buffer.from('bye'));
    const doc = await File.findById(json.file.id);
    const { token } = await makeShare(u.cookie, json.file.id);
    assert.equal((await api('DELETE', `/api/files/${json.file.id}`, { cookie: u.cookie })).status, 200);
    assert.ok(!(await readdir(STORAGE_DIR)).includes(doc.storageKey));
    assert.equal((await shareDownload(token)).status, 404);
  });
});

describe('authorization (IDOR)', () => {
  test("user B cannot download, delete, share, or revoke user A's things", async () => {
    const a = await registerUser();
    const b = await registerUser();
    const { json } = await upload(a.cookie, Buffer.from('A-private'));
    const fid = json.file.id;
    const share = await makeShare(a.cookie, fid);

    assert.equal((await api('GET', `/api/files/${fid}/download`, { cookie: b.cookie })).status, 404);
    assert.equal((await api('DELETE', `/api/files/${fid}`, { cookie: b.cookie })).status, 404);
    const sh = await api('POST', '/api/shares', { cookie: b.cookie, body: { fileId: fid, expiresInHours: 1, maxDownloads: 1 } });
    assert.equal(sh.status, 404);
    assert.equal((await api('DELETE', `/api/shares/${share.id}`, { cookie: b.cookie })).status, 404);

    const list = await (await api('GET', '/api/files', { cookie: b.cookie })).json();
    assert.equal(list.files.length, 0);
    // A's data is intact and A's share still works
    assert.equal((await shareDownload(share.token)).status, 200);
  });

  test('malformed ids return 404, not a 500', async () => {
    const u = await registerUser();
    assert.equal((await api('GET', '/api/files/not-an-id/download', { cookie: u.cookie })).status, 404);
    assert.equal((await api('DELETE', '/api/shares/not-an-id', { cookie: u.cookie })).status, 404);
  });

  test('NoSQL-injection style payloads are rejected by validation', async () => {
    const res = await api('POST', '/api/auth/login', { body: { email: { $gt: '' }, password: { $gt: '' } } });
    assert.equal(res.status, 400);
  });
});

describe('share links', () => {
  test('stores only a hash of the token', async () => {
    const u = await registerUser();
    const { json } = await upload(u.cookie, Buffer.from('h'));
    const { token, id } = await makeShare(u.cookie, json.file.id);
    const doc = await Share.findById(id);
    assert.notEqual(doc.tokenHash, token);
    assert.equal(doc.tokenHash.length, 64);
  });

  test('download cap holds under 20 parallel requests: exactly 3 succeed', async () => {
    const u = await registerUser();
    const plain = Buffer.concat([Buffer.from('DATA'), randomBytes(20_000)]);
    const { json } = await upload(u.cookie, plain);
    const { token, id } = await makeShare(u.cookie, json.file.id, { maxDownloads: 3 });

    const results = await Promise.all(Array.from({ length: 20 }, async () => {
      const r = await shareDownload(token);
      if (r.status === 200) assert.deepEqual(Buffer.from(await r.arrayBuffer()), plain);
      else await r.text();
      return r.status;
    }));
    assert.equal(results.filter((s) => s === 200).length, 3, JSON.stringify(results));
    assert.equal(results.filter((s) => s === 404).length, 17);
    assert.equal((await Share.findById(id)).downloadCount, 3);
  });

  test('expired link -> 404', async () => {
    const u = await registerUser();
    const { json } = await upload(u.cookie, Buffer.from('e'));
    const { token, id } = await makeShare(u.cookie, json.file.id);
    await Share.updateOne({ _id: id }, { expiresAt: new Date(Date.now() - 1000) });
    assert.equal((await shareDownload(token)).status, 404);
    assert.equal((await api('GET', `/api/s/${token}/meta`)).status, 404);
  });

  test('revoked link -> 404, and the error is identical to an unknown token (no state leak)', async () => {
    const u = await registerUser();
    const { json } = await upload(u.cookie, Buffer.from('r'));
    const { token, id } = await makeShare(u.cookie, json.file.id);
    assert.equal((await shareDownload(token)).status, 200);
    assert.equal((await api('DELETE', `/api/shares/${id}`, { cookie: u.cookie })).status, 200);

    const revoked = await shareDownload(token);
    const unknown = await shareDownload(randomBytes(32).toString('base64url'));
    assert.equal(revoked.status, 404); assert.equal(unknown.status, 404);
    assert.deepEqual(await revoked.json(), await unknown.json());
  });

  test('password: missing/wrong -> 401 and does NOT consume a download; right -> 200', async () => {
    const u = await registerUser();
    const { json } = await upload(u.cookie, Buffer.from('pw-protected'));
    const { token, id } = await makeShare(u.cookie, json.file.id, { password: 'sharepass1', maxDownloads: 1 });

    assert.equal((await shareDownload(token)).status, 401);
    assert.equal((await shareDownload(token, 'wrong')).status, 401);
    assert.equal((await Share.findById(id)).downloadCount, 0);

    const ok = await shareDownload(token, 'sharepass1');
    assert.equal(ok.status, 200);
    assert.equal(Buffer.from(await ok.arrayBuffer()).toString(), 'pw-protected');
    assert.equal((await shareDownload(token, 'sharepass1')).status, 404); // cap of 1 reached
  });

  test('share creation validates input', async () => {
    const u = await registerUser();
    const { json } = await upload(u.cookie, Buffer.from('v'));
    for (const bad of [{ maxDownloads: 0 }, { maxDownloads: 1000 }, { expiresInHours: 0 }, { expiresInHours: 9999 }, { password: 'abc' }]) {
      const r = await api('POST', '/api/shares', { cookie: u.cookie, body: { fileId: json.file.id, expiresInHours: 1, maxDownloads: 1, ...bad } });
      assert.equal(r.status, 400, JSON.stringify(bad));
    }
  });

  test('downloads are served as attachments with nosniff and no-store', async () => {
    const u = await registerUser();
    const { json } = await upload(u.cookie, Buffer.from('<script>alert(1)</script>'), 'evil.html');
    const { token } = await makeShare(u.cookie, json.file.id);
    const r = await shareDownload(token);
    assert.equal(r.headers.get('content-type'), 'application/octet-stream');
    assert.match(r.headers.get('content-disposition'), /^attachment/);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('cache-control'), 'no-store');
    await r.arrayBuffer();
  });
});

describe('activity log', () => {
  test('owner sees anonymous access to their shares; other users do not', async () => {
    const owner = await registerUser();
    const other = await registerUser();
    const { json } = await upload(owner.cookie, Buffer.from('log'));
    const { token } = await makeShare(owner.cookie, json.file.id, { password: 'sharepass1' });

    await shareDownload(token, 'wrong');
    await shareDownload(token, 'sharepass1');
    await new Promise((r) => setTimeout(r, 100));

    const ownerActs = (await (await api('GET', '/api/activity', { cookie: owner.cookie })).json()).items.map((i) => i.action);
    assert.ok(ownerActs.includes('SHARE_BAD_PASSWORD'));
    assert.ok(ownerActs.includes('SHARE_DOWNLOADED'));
    assert.ok(ownerActs.includes('FILE_UPLOADED'));

    const otherActs = (await (await api('GET', '/api/activity', { cookie: other.cookie })).json()).items.map((i) => i.action);
    assert.ok(!otherActs.includes('SHARE_DOWNLOADED'));
    assert.ok(!otherActs.includes('FILE_UPLOADED'));
  });
});
