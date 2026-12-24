<h1 align="center">SecureVault</h1>

<p align="center">
  Encrypted file storage and sharing, with links that expire, cap their downloads and can be revoked.
</p>

<p align="center">
  <a href="https://securevault-95fn.onrender.com"><b>Live demo</b></a> &nbsp;·&nbsp;
  <a href="docs/SECURITY.md">Security notes</a> &nbsp;·&nbsp;
  <a href="docs/DEPLOYMENT.md">Deployment</a>
</p>

<p align="center">
  <img alt="tests" src="https://img.shields.io/badge/tests-52%20passing-17212f?style=flat-square">
  <img alt="encryption" src="https://img.shields.io/badge/AES--256--GCM-chunked-17212f?style=flat-square">
  <img alt="node" src="https://img.shields.io/badge/node-%E2%89%A5%2020.6-17212f?style=flat-square">
</p>

<!--
Add screenshots: save PNGs in docs/screenshots/, then replace this comment with:

<p align="center">
  <img src="docs/screenshots/files.png" width="49%" alt="Files">
  <img src="docs/screenshots/share.png" width="49%" alt="Share dialog">
</p>
-->

The demo runs on free tiers, so the first request after a quiet period can take up to a minute.

## What it does

Files are encrypted on the server before they are stored. The owner can download them any time, or create a share link for someone else. A link can have an expiry, a download limit and a password, and it can be revoked. Every access is recorded in an activity log, including downloads by people who aren't signed in.

|  |  |
|---|---|
| **Encryption** | AES-256-GCM in 64 KB chunks. Each file has its own key, wrapped by a master key kept outside the database and storage. |
| **Sharing** | 256-bit random tokens, stored only as hashes. Expiry, download cap, optional password, revocation. |
| **Accounts** | Argon2id passwords, server-side sessions in an HttpOnly cookie, lockout after repeated failures. |
| **Hardening** | Rate limits, CSRF header check, security headers, input validation, executable uploads rejected by content. |
| **Storage** | Local disk in development, any S3-compatible bucket in production. |

## How it works

```mermaid
flowchart LR
  B[Browser<br/>React] -- HTTPS --> A[Express API]
  A --> M[(MongoDB<br/>metadata, wrapped keys,<br/>hashed tokens, activity)]
  A --> S[(Object storage<br/>encrypted files only)]
  A -. master key .-> K[Environment variable<br/>or key management service]
```

Neither the database nor the storage can decrypt a file on its own. Decrypting needs the file's wrapped key from MongoDB and the master key from outside both.

### Encrypting a file

A file is split into chunks, and each chunk is sealed separately:

```
header (17 bytes)   "SVLT" | version | chunk size | 8-byte random nonce prefix
each chunk          ciphertext + 16-byte GCM tag
nonce               prefix + chunk counter
authenticated data  header + chunk counter + "is this the last chunk" flag
```

Each chunk is verified before its plaintext leaves the server, so a damaged file fails early instead of being served.

<details>
<summary>What this protects against</summary>

<br>

| Attack | Why it fails |
|---|---|
| Changing bytes in a chunk | The GCM tag check fails before that chunk is released |
| Reordering chunks | The counter is part of the nonce and the authenticated data |
| Cutting the end off a file | The last chunk is flagged as final, so a shorter file has no valid ending |
| Editing the header | The header is authenticated with every chunk |
| Moving a wrapped key to another file | The file and owner ids are part of the key-wrapping data |

</details>

### Share links

Only the SHA-256 hash of a link's token is stored, so a database leak doesn't expose working links. A download checks that the link exists, isn't revoked or expired, and that the password is right. It then claims a download with a single atomic database update, so parallel requests can't go past the limit. A test sends 20 simultaneous downloads to a link capped at 3 and expects exactly 3 to succeed. Unknown, expired, revoked and used-up links all return the same 404.

## Stack

| | |
|---|---|
| Backend | Node.js, Express, Mongoose, zod, busboy |
| Frontend | React, Vite, Tailwind CSS |
| Data | MongoDB, S3-compatible object storage |
| Tests | Node's built-in test runner |
| Demo hosting | Render, MongoDB Atlas, Supabase Storage |

## Run it locally

You need Node 20.6 or newer and a MongoDB instance (Docker or Atlas).

```bash
# database
docker compose -f server/docker-compose.yml up -d

# API
cd server
npm install
cp .env.example .env
npm run gen-kek        # paste the output into KEK_V1 in .env
npm run dev            # http://localhost:4000

# client, in a second terminal
cd client
npm install
npm run dev            # http://localhost:5173
```

The Vite dev server proxies `/api` to the API, so the browser sees a single origin.

## Tests

```bash
cd server
npm run test:unit          # crypto and file checks, no database needed
npm run test:integration   # needs MongoDB, uses a separate test database
npm test                   # everything
```

The integration tests run the real API against a real database. They cover sign-in and lockout, access between users, tamper detection, size limits, link expiry and revocation, passwords, and the concurrent download limit. The storage tests also run against an S3-compatible server when the `S3_TEST_*` variables are set, for example a local MinIO.

<details>
<summary>API reference</summary>

<br>

State-changing requests need the header `X-Requested-With: SecureVault`.

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/auth/register`, `/login`, `/logout` | Account and session |
| GET | `/api/auth/me` | Current user |
| GET | `/api/files` | List your files |
| POST | `/api/files` | Upload (multipart, field `file`) |
| GET | `/api/files/:id/download` | Download and decrypt (owner only) |
| DELETE | `/api/files/:id` | Delete a file, its stored copy and its links |
| POST | `/api/shares` | Create a link (the URL is returned once) |
| GET | `/api/shares` | List your links |
| DELETE | `/api/shares/:id` | Revoke a link |
| GET | `/api/s/:token/meta` | Public link info |
| POST | `/api/s/:token/download` | Public download (`{ password? }`) |
| GET | `/api/activity` | Recent events on your account and files |

</details>

## Limits

SecureVault protects against a leaked database or storage bucket, stolen or guessed links, and tampered files. It does not protect against someone who has taken over the running server, because the server holds the keys while it serves downloads. File names and sizes are stored unencrypted. [docs/SECURITY.md](docs/SECURITY.md) has the full threat model and a list of known gaps.

## Roadmap

- [x] S3-compatible storage
- [x] Executable upload blocking
- [x] Deployment guide
- [ ] Client-side encryption, with the key in the link fragment so the server never sees it
- [ ] Master key rotation tool
