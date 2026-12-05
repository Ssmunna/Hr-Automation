import {
  createConsoleMailAdapter,
  createGmailAdapter,
  createSmtpMailAdapter,
  withRedirect,
} from './email.js';
import { createTelegramAdapter } from './telegram.js';
import { createWhatsAppAdapter } from './whatsapp.js';

/**
 * Builds the adapters. Settings are read at send time from `runtimeConfig` (Integrations screen, then the
 * environment), so a saved change applies without a restart. Tests pass their own fakes instead.
 */
export function createChannels(runtimeConfig, logger) {
  const consoleMail = createConsoleMailAdapter(logger);
  let gmail = { sig: '', adapter: null };

  return {
    EMAIL: {
      async send(message) {
        const cfg = await runtimeConfig.get('gmail');
        if (!cfg.enabled) return consoleMail.send(message);
        const sig = JSON.stringify([
          cfg.sender,
          cfg.appPassword,
          cfg.serviceAccountJson,
          cfg.serviceAccountPath,
        ]);
        if (gmail.sig !== sig)
          gmail = {
            sig,
            adapter: cfg.appPassword
              ? createSmtpMailAdapter({ user: cfg.sender, appPassword: cfg.appPassword })
              : createGmailAdapter({
                  sender: cfg.sender,
                  serviceAccountPath: cfg.serviceAccountPath,
                  serviceAccountJson: cfg.serviceAccountJson,
                }),
          };
        return withRedirect(gmail.adapter, cfg.redirectTo).send(message);
      },
    },
    TELEGRAM: {
      async send(message) {
        const cfg = await runtimeConfig.get('telegram');
        return createTelegramAdapter({ token: cfg.botToken }).send(message);
      },
    },
    WHATSAPP: {
      async send(message) {
        const cfg = await runtimeConfig.get('whatsapp');
        return createWhatsAppAdapter({
          token: cfg.token,
          phoneId: cfg.phoneId,
          dryRun: cfg.dryRun,
          logger,
        }).send(message);
      },
    },
  };
}

// Per-channel send rate (messages per second), applied in the send processor.
export const CHANNEL_RATE = { EMAIL: 2, WHATSAPP: 20, TELEGRAM: 25 };
