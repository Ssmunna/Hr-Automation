const TTL_MS = 10_000;

/**
 * Channel settings an admin saves on the Integrations screen (encrypted in integration_credentials),
 * falling back to the environment so a deployment that only uses .env keeps working.
 * The API and the worker are separate processes: each keeps a short cache and re-reads after TTL_MS.
 */
export function createRuntimeConfig({ prisma, crypto, env }) {
  const cache = new Map();

  async function stored(key) {
    const row = await prisma.integrationCredential.findUnique({ where: { key } });
    if (!row) return { isEnabled: null, fields: {} };
    let fields = {};
    try {
      fields = crypto.decryptJson(Buffer.from(row.configEnc).toString('utf8'));
    } catch {
      // an unreadable or empty blob counts as "nothing saved"
    }
    return { isEnabled: row.isEnabled, fields };
  }

  const pick = (saved, name, fallback) => {
    const v = saved.fields[name];
    return v === undefined || v === null || v === '' ? fallback : v;
  };

  const build = {
    async email() {
      const s = await stored('email');
      return {
        enabled: s.isEnabled ?? env.MAIL_TRANSPORT === 'gmail',
        host: pick(s, 'host', undefined),
        port: pick(s, 'port', 465),
        username: pick(s, 'username', undefined),
        password: pick(s, 'password', undefined),
        fromName: pick(s, 'fromName', undefined),
        // older .env setup: Gmail API with a service account
        sender: env.GMAIL_SENDER,
        serviceAccountPath: env.GOOGLE_SA_JSON_PATH,
        redirectTo: env.MAIL_REDIRECT_TO,
      };
    },
    async telegram() {
      const s = await stored('telegram');
      return {
        enabled: Boolean(s.isEnabled),
        botToken: pick(s, 'botToken', env.TELEGRAM_BOT_TOKEN),
        botUsername: pick(s, 'botUsername', env.TELEGRAM_BOT_USERNAME),
        webhookSecret: pick(s, 'webhookSecret', env.TELEGRAM_WEBHOOK_SECRET),
      };
    },
    async whatsapp() {
      const s = await stored('whatsapp');
      return {
        enabled: Boolean(s.isEnabled),
        token: pick(s, 'token', env.WHATSAPP_TOKEN),
        phoneId: pick(s, 'phoneId', env.WHATSAPP_PHONE_ID),
        dryRun: pick(s, 'dryRun', env.WHATSAPP_DRY_RUN),
      };
    },
  };

  return {
    async get(key) {
      const hit = cache.get(key);
      if (hit && hit.at > Date.now()) return hit.value;
      const value = await build[key]();
      cache.set(key, { at: Date.now() + TTL_MS, value });
      return value;
    },
    /** What is saved on the screen only (no environment fallback), for the admin form. */
    stored,
    invalidate: () => cache.clear(),
  };
}
