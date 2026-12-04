import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3000),
  APP_URL: z.url(),
  APP_VERSION: z.string().default('dev'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().startsWith('postgresql://'),
  REDIS_URL: z.string().startsWith('redis://'),
  MINIO_ENDPOINT: z.url(),
  MINIO_ACCESS_KEY: z.string().min(1),
  MINIO_SECRET_KEY: z.string().min(1),
  MINIO_BUCKET: z.string().min(3).max(63),
  WEB_INDEX_HTML: z.string().optional(), // built web app index.html; lets /jobs/:slug carry share-preview meta tags
  // Outgoing channels. Without Gmail credentials the console transport only logs the message.
  MAIL_TRANSPORT: z.enum(['gmail', 'console']).default('console'),
  MAIL_REDIRECT_TO: z.email().optional(), // staging: every email goes to this one inbox
  GMAIL_SENDER: z.email().optional(),
  GOOGLE_SA_JSON_PATH: z.string().optional(),
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_BOT_USERNAME: z.string().optional(), // for the t.me/<bot>?start=<token> link
  TELEGRAM_WEBHOOK_SECRET: z.string().min(16).optional(), // checked on every webhook call
  WHATSAPP_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_ID: z.string().optional(),
  WHATSAPP_DRY_RUN: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  // Key ring "kid:base64(32 bytes),…"; new writes use the active kid. The blind index key never changes.
  SAF_ENC_KEYS: z.string().min(1),
  SAF_ENC_ACTIVE_KID: z.string().min(1),
  SAF_BLIND_INDEX_KEY: z.string().min(32),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
});

/** Parses the environment; the process exits with a readable message when it is invalid. */
export function loadEnv(source = process.env) {
  const result = schema.safeParse(source);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    console.error(`Invalid configuration:\n${lines.join('\n')}`);
    process.exit(1);
  }
  return result.data;
}
