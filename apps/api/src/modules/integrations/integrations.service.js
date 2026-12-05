import { JWT } from 'google-auth-library';
import { AppError } from '../../lib/errors.js';
import { audit } from '../audit/audit.service.js';
import { createGmailAdapter } from '../notifications/channels/email.js';

/** What each card asks for. `secret` fields are never sent back; leaving one blank keeps the saved value. */
export const DEFINITIONS = {
  gmail: {
    label: 'Email (Gmail)',
    fields: [
      { name: 'sender', label: 'Sender mailbox', type: 'email', required: true },
      {
        name: 'serviceAccountJson',
        label: 'Service account key (JSON)',
        type: 'json',
        secret: true,
      },
      {
        name: 'redirectTo',
        label: 'Send every email to this address only (staging)',
        type: 'email',
      },
    ],
  },
  telegram: {
    label: 'Telegram',
    fields: [
      { name: 'botToken', label: 'Bot token', type: 'text', secret: true },
      { name: 'botUsername', label: 'Bot username (without @)', type: 'text' },
      {
        name: 'webhookSecret',
        label: 'Webhook secret (16+ characters)',
        type: 'text',
        secret: true,
      },
    ],
  },
  whatsapp: {
    label: 'WhatsApp',
    fields: [
      { name: 'token', label: 'Access token', type: 'text', secret: true },
      { name: 'phoneId', label: 'Phone number ID', type: 'text' },
      { name: 'dryRun', label: 'Dry run (log messages, send nothing)', type: 'boolean' },
    ],
  },
};

const REQUIRED_TO_ENABLE = {
  gmail: ['sender', 'serviceAccountJson'],
  telegram: ['botToken', 'botUsername', 'webhookSecret'],
  whatsapp: ['token', 'phoneId'],
};

const def = (key) => {
  const d = DEFINITIONS[key];
  if (!d) throw new AppError('NOT_FOUND', 'Unknown integration');
  return d;
};

/** Admin screen for channel credentials (gmail, telegram, whatsapp). Secrets are encrypted at rest and never returned. */
export function createIntegrationsService({ prisma, crypto, runtimeConfig, env, fetchFn = fetch }) {
  const view = (key, row, fields) => ({
    key,
    label: DEFINITIONS[key].label,
    isEnabled: row?.isEnabled ?? false,
    isConfigured: REQUIRED_TO_ENABLE[key].every((n) => Boolean(fields[n])),
    lastCheckAt: row?.lastCheckAt ?? null,
    lastCheckOk: row?.lastCheckOk ?? null,
    fields: DEFINITIONS[key].fields.map((f) => ({
      name: f.name,
      label: f.label,
      type: f.type,
      secret: Boolean(f.secret),
      required: Boolean(f.required),
      ...(f.secret ? { isSet: Boolean(fields[f.name]) } : { value: fields[f.name] ?? null }),
    })),
  });

  async function readRow(key, client = prisma) {
    const row = await client.integrationCredential.findUnique({ where: { key } });
    const { fields } = await runtimeConfig.stored(key);
    return { row, fields };
  }

  async function list() {
    const out = [];
    for (const key of Object.keys(DEFINITIONS)) {
      const { row, fields } = await readRow(key);
      out.push(view(key, row, fields));
    }
    return out;
  }

  async function save(ctx, key, { fields = {}, isEnabled }) {
    const d = def(key);
    const known = new Set(d.fields.map((f) => f.name));
    for (const name of Object.keys(fields))
      if (!known.has(name)) throw new AppError('VALIDATION_FAILED', `Unknown field ${name}`);
    if (fields.serviceAccountJson) {
      try {
        const k = JSON.parse(fields.serviceAccountJson);
        if (!k.client_email || !k.private_key) throw new Error();
      } catch {
        throw new AppError('VALIDATION_FAILED', 'That is not a service account key file');
      }
    }
    if (fields.webhookSecret && fields.webhookSecret.length < 16)
      throw new AppError('VALIDATION_FAILED', 'The webhook secret needs at least 16 characters');
    await prisma.$transaction(async (tx) => {
      const { row, fields: current } = await readRow(key, tx);
      const next = { ...current };
      const changed = [];
      for (const f of d.fields) {
        if (!(f.name in fields)) continue;
        const v = fields[f.name];
        if (f.secret && (v === '' || v == null)) continue; // blank keeps the saved secret
        if (v === '' || v == null) delete next[f.name];
        else next[f.name] = v;
        changed.push(f.name);
      }
      const enabled = isEnabled ?? row?.isEnabled ?? false;
      if (enabled) {
        const missing = REQUIRED_TO_ENABLE[key].filter((n) => !next[n]);
        if (missing.length)
          throw new AppError(
            'VALIDATION_FAILED',
            `Fill in ${missing.join(', ')} before turning it on`,
          );
      }
      const data = {
        configEnc: Buffer.from(crypto.encryptJson(next), 'utf8'),
        isEnabled: enabled,
        updatedById: ctx.userId,
      };
      await tx.integrationCredential.upsert({
        where: { key },
        create: { key, ...data },
        update: data,
      });
      // Names only: the audit log never holds a secret value.
      await audit(tx, ctx, {
        action: 'integration.update',
        entityType: 'Integration',
        entityId: key,
        before: { isEnabled: row?.isEnabled ?? false },
        after: { isEnabled: enabled, changedFields: changed },
      });
    });
    runtimeConfig.invalidate();
    const { row, fields: saved } = await readRow(key);
    return view(key, row, saved);
  }

  async function record(key, ok) {
    await prisma.integrationCredential.updateMany({
      where: { key },
      data: { lastCheckAt: new Date(), lastCheckOk: ok },
    });
  }

  const checks = {
    async gmail({ fields }, { to }) {
      if (!fields.sender || !fields.serviceAccountJson)
        throw new Error('Save the sender mailbox and the service account key first');
      if (!to) throw new Error('Say which address should receive the test email');
      const k = JSON.parse(fields.serviceAccountJson);
      await new JWT({
        email: k.client_email,
        key: k.private_key,
        scopes: ['https://www.googleapis.com/auth/gmail.send'],
        subject: fields.sender,
      }).authorize();
      await createGmailAdapter({
        sender: fields.sender,
        serviceAccountJson: fields.serviceAccountJson,
      }).send({
        to,
        subject: 'SAF test email',
        text: 'This is a test from the SAF Integrations screen. Email sending works.',
        html: '<p>This is a test from the SAF Integrations screen. Email sending works.</p>',
      });
      return `Test email sent to ${to}`;
    },
    async telegram({ fields }) {
      if (!fields.botToken) throw new Error('Save the bot token first');
      const res = await fetchFn(`https://api.telegram.org/bot${fields.botToken}/getMe`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok)
        throw new Error(body.description ?? `Telegram answered ${res.status}`);
      const name = body.result?.username;
      if (fields.botUsername && name && fields.botUsername !== name)
        throw new Error(`The token belongs to @${name}, not @${fields.botUsername}`);
      return `Connected as @${name}`;
    },
    async whatsapp({ fields }) {
      if (!fields.token || !fields.phoneId)
        throw new Error('Save the token and the phone number ID first');
      const res = await fetchFn(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(fields.phoneId)}?fields=display_phone_number,verified_name`,
        { headers: { authorization: `Bearer ${fields.token}` } },
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error?.message ?? `WhatsApp answered ${res.status}`);
      return `Connected to ${body.display_phone_number ?? fields.phoneId}`;
    },
  };

  /** Tries the saved settings against the provider; the result is remembered on the card. */
  async function test(ctx, key, input = {}) {
    def(key);
    const { fields } = await readRow(key);
    try {
      const message = await checks[key]({ fields }, input);
      await record(key, true);
      return { ok: true, message };
    } catch (err) {
      await record(key, false);
      return { ok: false, message: String(err.message).replaceAll(fields.botToken ?? '\0', '***') };
    }
  }

  /** Points Telegram at this server (needs a public https APP_URL). */
  async function registerTelegramWebhook() {
    const { fields } = await readRow('telegram');
    if (!fields.botToken || !fields.webhookSecret)
      throw new AppError('VALIDATION_FAILED', 'Save the bot token and the webhook secret first');
    if (!env.APP_URL.startsWith('https://'))
      throw new AppError(
        'VALIDATION_FAILED',
        'Telegram needs a public https address; this server uses ' + env.APP_URL,
      );
    const res = await fetchFn(`https://api.telegram.org/bot${fields.botToken}/setWebhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        url: `${env.APP_URL}/webhooks/telegram`,
        secret_token: fields.webhookSecret,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.ok)
      throw new AppError(
        'INTEGRATION_FAILED',
        body.description ?? `Telegram answered ${res.status}`,
      );
    return { ok: true, message: `Webhook set to ${env.APP_URL}/webhooks/telegram` };
  }

  return { list, save, test, registerTelegramWebhook };
}
