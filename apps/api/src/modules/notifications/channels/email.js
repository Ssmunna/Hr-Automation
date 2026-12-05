import nodemailer from 'nodemailer';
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

/**
 * Any mail server over SMTP: host, port, the mailbox and its password. Port 465 is a secure connection
 * from the start; other ports (587) upgrade it. `transporter` is injectable for tests.
 */
export function createSmtpMailAdapter({ host, port, user, password, fromName, transporter }) {
  const mail =
    transporter ??
    nodemailer.createTransport({
      host,
      port: Number(port),
      secure: Number(port) === 465,
      auth: { user, pass: password },
    });
  const explain = (err) => {
    if (err.code === 'EAUTH' || err.responseCode === 535)
      return new PermanentError(
        'The mail server did not accept the email address or the password. Check both and try again.',
      );
    if (err.code === 'ENOTFOUND' || err.code === 'ECONNREFUSED' || err.code === 'ETIMEDOUT')
      return new RetryableError(
        `Cannot reach the mail server "${host}:${port}". Check the server name and port.`,
      );
    return null;
  };
  const from = fromName ? { name: fromName, address: user } : user;
  return {
    async send({ to, subject, html, text, attachments = [] }) {
      try {
        const info = await mail.sendMail({ from, to, subject, html, text, attachments });
        return { providerMessageId: info.messageId };
      } catch (err) {
        const known = explain(err);
        if (known) throw known;
        if (typeof err.responseCode === 'number' && err.responseCode < 500)
          throw new RetryableError(err.message); // 4xx: try again later
        if (typeof err.responseCode === 'number') throw new PermanentError(err.message);
        throw new RetryableError(err.message); // network error
      }
    },
    /** Logs in without sending anything, so a wrong password is reported as exactly that. */
    async verify() {
      try {
        await mail.verify();
      } catch (err) {
        throw explain(err) ?? new Error(err.message);
      }
    },
  };
}
