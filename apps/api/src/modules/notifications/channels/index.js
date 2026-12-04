import { createConsoleMailAdapter, createGmailAdapter, withRedirect } from './email.js';
import { createTelegramAdapter } from './telegram.js';
import { createWhatsAppAdapter } from './whatsapp.js';

/** Builds the adapters from the environment. Tests pass their own fakes instead. */
export function createChannels(env, logger) {
  const email =
    env.MAIL_TRANSPORT === 'gmail'
      ? createGmailAdapter({
          sender: env.GMAIL_SENDER,
          serviceAccountPath: env.GOOGLE_SA_JSON_PATH,
        })
      : createConsoleMailAdapter(logger);
  return {
    EMAIL: withRedirect(email, env.MAIL_REDIRECT_TO),
    TELEGRAM: createTelegramAdapter({ token: env.TELEGRAM_BOT_TOKEN }),
    WHATSAPP: createWhatsAppAdapter({
      token: env.WHATSAPP_TOKEN,
      phoneId: env.WHATSAPP_PHONE_ID,
      dryRun: env.WHATSAPP_DRY_RUN,
      logger,
    }),
  };
}

// Per-channel send rate (messages per second), applied in the send processor.
export const CHANNEL_RATE = { EMAIL: 2, WHATSAPP: 20, TELEGRAM: 25 };
