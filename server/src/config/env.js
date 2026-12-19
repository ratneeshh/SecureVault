import { z } from 'zod';

const schema = z.object({
  PORT: z.coerce.number().default(4000),
  MONGO_URI: z.string().min(1),
  CLIENT_ORIGIN: z.string().url(),
  COOKIE_SECURE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  MAX_FILE_MB: z.coerce.number().int().positive().default(50),
  KEK_CURRENT_VERSION: z.coerce.number().int().positive().default(1),

  // Where encrypted blobs live: local disk (dev) or any S3-compatible bucket (Cloudflare R2, AWS S3, MinIO)
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  STORAGE_DIR: z.string().default('./storage-data'),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().default('auto'),
  S3_ENDPOINT: z.string().url().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),

  // If set, the API also serves the built React app from this folder (one origin in production)
  SERVE_CLIENT_DIR: z.string().optional(),
}).superRefine((v, ctx) => {
  if (v.STORAGE_DRIVER === 's3') {
    for (const k of ['S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY']) {
      if (!v[k]) ctx.addIssue({ code: 'custom', path: [k], message: `${k} is required when STORAGE_DRIVER=s3` });
    }
  }
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment:');
  for (const i of parsed.error.issues) console.error(`  ${i.path.join('.')}: ${i.message}`);
  process.exit(1);
}

export const env = {
  ...parsed.data,
  MAX_FILE_BYTES: parsed.data.MAX_FILE_MB * 1024 * 1024,
};
