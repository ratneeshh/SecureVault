# SecureVault

Encrypted file storage and sharing. Server-side envelope encryption (v1), client-side E2EE planned (v2).

## Run locally
```bash
docker compose -f server/docker-compose.yml up -d      # MongoDB (or use a free Atlas URI)
cd server
npm install
cp .env.example .env                                   # then set KEK_V1 below
npm run gen-kek                                        # paste output into KEK_V1 in .env
npm test                                               # crypto tests (no DB needed)
npm run dev                                            # API on :4000
```
Requires Node >= 20.6.

## Threat model
| Threat | Defense |
|---|---|
| DB / storage leaked | Files encrypted per-file (DEK), DEKs wrapped by a KEK kept outside DB/storage |
| Stolen/guessed share link | 256-bit random token stored as SHA-256 hash, expiry, download cap, optional password, revocation |
| Tampered ciphertext | Per-chunk AES-GCM with position + final-flag AAD; fail closed |
| Brute force | Argon2id, rate limits, account lockout |
| Compromised running server (v1) | OUT OF SCOPE - motivation for v2 (client-side encryption) |

## Known limitations / TODO (Phase 7)
- Magic-byte file validation not yet implemented (downloads are forced as attachment + nosniff meanwhile)
- Share download counts are consumed even if the transfer fails midway
- Registration reveals whether an email exists (usual UX trade-off)
- Local disk storage only; add an S3/R2 adapter before deploying to Render (ephemeral disk)

## API
POST /api/auth/register | login | logout, GET /api/auth/me
GET /api/files, POST /api/files (multipart, field `file`), GET /api/files/:id/download, DELETE /api/files/:id
POST /api/shares, GET /api/shares, DELETE /api/shares/:id
GET /api/s/:token/meta, POST /api/s/:token/download {password?}
GET /api/activity

All state-changing requests need header `X-Requested-With: SecureVault`.
