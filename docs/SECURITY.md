# Security design and limitations

This document says what SecureVault protects, what it doesn't, and where the known gaps are.

## Threat model

| Threat | Defense | Status |
|---|---|---|
| Database dump | Passwords are Argon2id hashes; session and share tokens are stored as SHA-256 hashes; file keys are stored wrapped | Covered |
| Storage (disk or bucket) leak | Files are AES-256-GCM ciphertext; keys are not stored next to them | Covered |
| Stolen or guessed share link | 256-bit random tokens, expiry, download cap, optional password, revocation | Covered |
| Tampered or truncated ciphertext | Per-chunk GCM with counter and final-chunk flag in the AAD; the server fails closed | Covered |
| Password guessing | Argon2id, per-IP rate limits, account lockout after 5 failures | Covered |
| Cross-user access (IDOR) | Every file and share query is scoped by owner; covered by integration tests | Covered |
| CSRF | SameSite=Strict cookie plus a required custom header on state-changing requests | Covered |
| NoSQL injection | Inputs validated with zod (strings only); malformed ids rejected | Covered |
| Concurrent abuse of download limits | Atomic check-and-increment in one database operation | Covered |
| **Compromised running server (v1)** | The server decrypts files to serve them, so an attacker with live control of it can too | **Out of scope for v1** |
| Malicious file contents | Native executables are rejected by magic bytes; files are always served as `application/octet-stream` attachments with `nosniff`; no malware scan | Partial |

## Key management

- Each file has its own random data key (DEK). Compromising one DEK exposes one file.
- DEKs are wrapped with a master key (KEK). The wrapping is bound to `fileId:ownerId:kekVersion`.
- In development the KEK comes from the `KEK_V1` environment variable. In production it should come from a key management service (AWS KMS, GCP KMS, Vault) so the key never sits in an environment file. `src/crypto/keys.js` is the single place to change.
- Each file records the `kekVersion` that wrapped its key, which makes rotation possible. A rotation tool (re-wrapping existing DEKs) is **not implemented yet**.
- Data keys are zeroed in memory after use where practical (Node gives limited guarantees here).

## Known limitations

These are real gaps. Most are scoped for later work.

1. **Server-side encryption only.** Anyone who controls the running server and the master key can read files. Client-side encryption (planned) removes this.
2. **Metadata is not encrypted.** File names, sizes, timestamps and activity are stored in plaintext in the database.
3. **Limited file content validation.** Windows, Linux and macOS executables are rejected by their first bytes, so renaming one doesn't help. Scripts, documents with macros and archives are allowed, and there is no malware scan. Downloads are forced as attachments, which limits the browser-side risk.
4. **A failed download still uses up a share download.** The counter is claimed before streaming starts.
5. **Registration reveals whether an email exists.** This is a usability trade-off; login does not reveal it.
6. **No email verification or password reset.** A forgotten password has no recovery path.
7. **Rate limits are in-memory.** They are per process and reset on restart. Running several API instances needs a shared store such as Redis.
8. **Local disk is development only.** Hosts with ephemeral disks lose the files on redeploy, so deployments use the S3-compatible adapter (R2, S3, MinIO).
9. **A downloaded copy can't be revoked.** Revoking a link stops future downloads only.
10. **The activity log is not tamper-evident.** Rows could be altered by someone with database write access. Hash-chaining rows would address this.
11. **Public downloads buffer the file in the browser** before saving. Fine for the default 50 MB limit, not for very large files.

## Reporting issues

This is a learning project. If you find a vulnerability, open an issue on the repository.
