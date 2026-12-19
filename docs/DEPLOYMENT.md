# Deploying SecureVault (free tiers)

One web service on Render serves both the API and the built React app, so the browser sees a single origin. Data lives in MongoDB Atlas (metadata) and Cloudflare R2 (encrypted files).

Free tiers and dashboards change. Treat the labels below as a guide and check each provider's current docs if something doesn't match.

## 0. Before you start

- Generate a **new** master key for production. Never reuse your development key:
  ```bash
  cd server && npm run gen-kek
  ```
- **Back that key up** (a password manager is fine). It is the only thing that can unlock the stored files. If it is lost, every file is permanently unreadable, and that is by design.
- Make sure `.env` is not committed (`git status` must not list it).

## 1. MongoDB Atlas (metadata)

1. Create a free **M0** cluster.
2. Database Access: create a user with a strong password (letters and digits avoid URL-encoding problems).
3. Network Access: allow `0.0.0.0/0`. Render's free tier has no fixed outbound IP, so the database password is the protection here. Use a long one.
4. Connect, choose Drivers, and copy the connection string. Put the database name in it, for example `mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/securevault`. This is `MONGO_URI`.

## 2. Cloudflare R2 (encrypted files)

1. In the Cloudflare dashboard, open **R2** and create a bucket, for example `securevault-files`. Leave it **private** (no public access, no custom domain).
2. Create an **R2 API token** with **Object Read & Write**, scoped to that one bucket. Save the Access Key ID and Secret Access Key.
3. Your endpoint is `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` (the account id is shown on the R2 page).

Values for the app:

| Variable | Value |
|---|---|
| `S3_BUCKET` | your bucket name |
| `S3_ENDPOINT` | the endpoint above |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | from the token |
| `S3_REGION` | `auto` |

Even if the bucket or token leaked, the files in it are ciphertext.

## 3. Render (the app)

1. Push the repo to GitHub (it already contains `render.yaml`).
2. On Render choose **New, Blueprint**, pick the repository, and apply. It creates the `securevault` web service.
3. When it asks for the secret variables, enter `MONGO_URI`, `KEK_V1` (the new key), the four `S3_*` values, and for now a placeholder for `CLIENT_ORIGIN`.
4. After the first deploy Render shows your URL (for example `https://securevault-xxxx.onrender.com`). Set `CLIENT_ORIGIN` to exactly that URL (no trailing slash) and redeploy. Share links are built from this value.
5. Open the URL, register, upload a file, create a share link, and open it in a private window.

## 4. Things to know

- **Free tier sleep.** A free Render service sleeps after a period without traffic and takes a while to wake up. Open it before showing it to anyone.
- **Single instance.** Rate limits are kept in memory per process, which is fine for one instance. Several instances would need a shared store such as Redis.
- **Updating.** Pushing to the connected branch redeploys automatically.
- **Key rotation.** Each file records which master key version wrapped its key, but a re-wrap tool is not built yet. Don't change `KEK_V1` on a live deployment.
- **Costs.** The free tiers have limits (storage, bandwidth, hours). Check them before sharing the link widely.

## 5. Quick checks after deploying

```bash
curl https://YOUR-URL/api/health                 # {"ok":true}
curl https://YOUR-URL/api/nope                    # {"error":"Not found"} (JSON, not a web page)
curl -I https://YOUR-URL/ | grep -i strict-trans  # HSTS header present
```
