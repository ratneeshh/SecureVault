import { z } from 'zod';

const schema = z.object({
  PORT: z.coerce.number().default(4000),
  MONGO_URI: z.string().min(1),
  CLIENT_ORIGIN: z.string().url(),
  COOKIE_SECURE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  STORAGE_DIR: z.string().default('./storage-data'),
  MAX_FILE_MB: z.coerce.number().int().positive().default(50),
  KEK_CURRENT_VERSION: z.coerce.number().int().positive().default(1),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = {
  ...parsed.data,
  MAX_FILE_BYTES: parsed.data.MAX_FILE_MB * 1024 * 1024,
};
