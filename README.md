# SecureVault

Encrypted file storage and sharing. Files are encrypted before they reach the disk, and they can be shared through links that expire, cap their downloads, can be password-protected, and can be revoked.

**Live demo:** https://securevault-95fn.onrender.com (free tier, the first load can take up to a minute to wake)

**Stack:** Node.js, Express, MongoDB (Mongoose), React, Vite, Tailwind CSS
**Crypto:** AES-256-GCM (chunked streaming), envelope encryption (per-file key wrapped by a master key), Argon2id
**Tests:** 52 passing (crypto, executable blocker, storage adapters, and 26 API integration tests including a concurrency test)

<!-- Add screenshots: save PNGs in docs/screenshots/ and reference them here, for example:
![Files](docs/screenshots/files.png) -->

## Features

- Register, sign in, sign out with server-side sessions (HttpOnly, SameSite=Strict cookie)
- Upload files: streamed, size-limited, encrypted in 64 KB chunks, never held whole in memory
- Native executables (Windows, Linux, macOS) are rejected by their magic bytes, whatever the file is named
- Storage on local disk for development or any S3-compatible bucket (Cloudflare R2, AWS S3, MinIO) for deployment
- Download with on-the-fly decryption; every chunk is authenticated before it is released
- Share links with expiry, maximum downloads, optional password, and revocation
- Activity log, including anonymous access to your share links
- Rate limiting, account lockout, CSRF header guard, security headers, input validation

## Architecture

```mermaid
flowchart LR
  B[Browser<br/>React + Vite] -- HTTPS, cookie session --> A[Express API]
  A --> M[(MongoDB<br/>users, sessions, file metadata,<br/>wrapped keys, share hashes, activity)]
  A --> S[(Blob storage<br/>encrypted files only)]
  A -. fetches KEK .-> K[Master key<br/>env var in dev,<br/>KMS / secrets manager in prod]
```

The database and the blob storage never hold anything that can decrypt a file on its own. Decrypting needs the per-file key (stored wrapped in MongoDB) and the master key (kept outside both).

### Encryption design

Each file gets its own random 256-bit data key (DEK). The DEK is wrapped by a master key (KEK) with AES-256-GCM, and the wrapping is bound to `fileId:ownerId:kekVersion`, so a wrapped key copied onto another file or owner fails to unwrap. The file itself is encrypted as a stream of chunks:

```
header (17 bytes)   "SVLT" | version | chunk size | 8-byte random nonce prefix
chunk 0 .. N        ciphertext || 16-byte GCM tag
per chunk           nonce = prefix || counter
                    AAD   = header || counter || is-final-chunk flag
```

| Attack | Why it fails |
|---|---|
| Flip any byte of a chunk | GCM tag check fails before that chunk's plaintext is released |
| Reorder chunks | The chunk counter is part of the nonce and AAD |
| Cut off the end of the file | The last chunk is marked final in its AAD, so a truncated file has no valid final chunk |
| Edit the header (chunk size, prefix) | The header is part of every chunk's AAD |
| Move a wrapped key to another file | The file and owner ids are part of the key-wrapping AAD |

The server also sends `Content-Length` equal to the plaintext size and aborts the connection on any failure, so a failed download is visibly incomplete instead of looking successful.

### Share links

A link carries a 256-bit random token. Only its SHA-256 hash is stored, so a database leak doesn't expose live links. Downloading checks, in order: link exists, not revoked, not expired, password correct (Argon2id), and then **atomically** claims a download with one database update (`downloadCount < maxDownloads`). Because the check and the increment are a single operation, parallel requests can't exceed the cap. This is verified by a test that fires 20 parallel downloads at a link capped at 3 and asserts exactly 3 succeed. Unknown, expired, revoked and used-up links all return the same 404 so link state isn't leaked.

## Project structure

```
server/
  src/
    config/        environment validation (zod)
    crypto/        chunkCipher.js, envelope.js, keys.js, tokens.js
    storage/       storage adapters: local disk and S3-compatible (R2, S3, MinIO)
    models/        Mongoose models
    middleware/    auth, CSRF guard, rate limits, error handling
    modules/       auth, files, shares, activity
  tests/           crypto unit tests + API integration tests
client/
  src/             React app (pages, components, API helpers)
docs/              security design, limitations, deployment guide
render.yaml        Render blueprint
```

## Run locally

Requirements: Node 20.6 or newer, and MongoDB (Docker or Atlas).

```bash
# 1. Database
docker compose -f server/docker-compose.yml up -d

# 2. API
cd server
npm install
cp .env.example .env
npm run gen-kek          # paste the output into KEK_V1 in .env
npm run dev              # http://localhost:4000

# 3. Client (second terminal)
cd client
npm install
npm run dev              # http://localhost:5173
```

The Vite dev server proxies `/api` to the API, so the browser sees a single origin.

## Tests

```bash
cd server
npm run test:unit          # crypto only, no database needed
npm run test:integration   # needs MongoDB; uses a separate securevault_test database
npm test                   # everything
```

The storage adapter tests also run against an S3-compatible server when `S3_TEST_ENDPOINT`, `S3_TEST_BUCKET`, `S3_TEST_ACCESS_KEY` and `S3_TEST_SECRET_KEY` are set (for example a local MinIO).

What the integration tests cover: authentication and lockout, session invalidation, CSRF guard, Argon2id storage, ciphertext on disk, tamper detection, size-limit handling, IDOR checks across users, NoSQL-injection payloads, hashed share tokens, the 20-parallel-download cap, expired and revoked links, password handling, response headers, and the activity log.

## API

All state-changing requests need the header `X-Requested-With: SecureVault`.

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/auth/register`, `/login`, `/logout` | Account and session |
| GET | `/api/auth/me` | Current user |
| GET | `/api/files` | List own files |
| POST | `/api/files` | Upload (multipart, field `file`) |
| GET | `/api/files/:id/download` | Download and decrypt (owner only) |
| DELETE | `/api/files/:id` | Delete file, blob and links |
| POST | `/api/shares` | Create link (returns the URL once) |
| GET | `/api/shares` | List own links |
| DELETE | `/api/shares/:id` | Revoke link |
| GET | `/api/s/:token/meta` | Public link info |
| POST | `/api/s/:token/download` | Public download (`{ password? }`) |
| GET | `/api/activity` | Recent events on own account and files |

## Security notes

See [docs/SECURITY.md](docs/SECURITY.md) for the threat model, what is and isn't protected, and known limitations. The short version: this protects against leaks of the database or the storage, stolen or guessed share links, and tampered files. It does **not** protect against a fully compromised running server, because the server holds the keys while serving downloads.

## Deploying

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): Render for the app, MongoDB Atlas for metadata, Cloudflare R2 for encrypted files, all on free tiers.

## Roadmap

- [x] S3-compatible storage adapter (Cloudflare R2)
- [x] Executable file blocking by magic bytes
- [x] Deployment guide
- [ ] Client-side (end-to-end) encryption with the key in the link fragment
- [ ] Master key rotation tool
