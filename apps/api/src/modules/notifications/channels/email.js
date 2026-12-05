import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import { JWT } from 'google-auth-library';
import { readFileSync } from 'node:fs';
import { PermanentError, RetryableError, classifyHttp } from './errors.js';

const SEND_URL = (sender) =>
  `https://gmail.googleapis.com/gmail/v1/users/${encodeURIComponent(sender)}/messages/send`;

/** Gmail API as the HR mailbox (service account with domain-wide delegation). `request` is injectable for tests. */
export function createGmailAdapter({ sender, serviceAccountPath, serviceAccountJson, request }) {
  let client;
  const call =
    request ??
    (async (opts) => {
      if (!client) {
        const key = serviceAccountJson
          ? JSON.parse(serviceAccountJson)
          : JSON.parse(readFileSync(serviceAccountPath, 'utf8'));
        client = new JWT({
          email: key.client_email,
          key: key.private_key,
          scopes: ['https://www.googleapis.com/auth/gmail.send'],
          subject: sender,
        });
      }
      return client.request(opts);
    });

  return {
    async send({ to, subject, html, text, attachments = [] }) {
      const raw = await new MailComposer({ from: sender, to, subject, html, text, attachments })
        .compile()
        .build();
      try {
        const res = await call({
          url: SEND_URL(sender),
          method: 'POST',
          data: { raw: raw.toString('base64url') },
        });
        return { providerMessageId: res.data?.id };
      } catch (err) {
        const status = err.response?.status ?? err.status ?? err.code;
        if (typeof status === 'number')
          throw classifyHttp(status, err.response?.data?.error?.message ?? err.message);
        throw new RetryableError(err.message); // network error
      }
    },
  };
}

/** Development: nothing leaves the machine. */
export function createConsoleMailAdapter(logger) {
  return {
    async send({ to, subject, text }) {
      logger.info({ to, subject, text }, 'email (console transport, not sent)');
      return { providerMessageId: `console-${Date.now()}` };
    },
  };
}

/** Staging safety: every email goes to one inbox, enforced here and not by a setting (11-dev-workflow-ci.md §3). */
export function withRedirect(adapter, redirectTo) {
  if (!redirectTo) return adapter;
  return {
    send: ({ to, subject, ...rest }) =>
      adapter.send({ ...rest, to: redirectTo, subject: `[to: ${to}] ${subject}` }),
  };
}

export { PermanentError };
