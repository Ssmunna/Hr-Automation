import { PermanentError, classifyHttp, RetryableError } from './errors.js';

/** Meta Cloud API, approved templates only. Dry-run (the default) logs the message and sends nothing. */
export function createWhatsAppAdapter({ token, phoneId, dryRun, logger, fetchFn = fetch }) {
  return {
    async send({ to, templateName, language, params = [] }) {
      if (dryRun) {
        logger.info({ to, templateName, language, params }, 'whatsapp (dry run, not sent)');
        return { providerMessageId: `dry-${Date.now()}` };
      }
      if (!token || !phoneId) throw new PermanentError('WhatsApp is not configured');
      if (!templateName) throw new PermanentError('WhatsApp needs an approved template name');
      let res;
      try {
        res = await fetchFn(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: to.replace(/^\+/, ''),
            type: 'template',
            template: {
              name: templateName,
              language: { code: language },
              components: [
                {
                  type: 'body',
                  parameters: params.map((text) => ({ type: 'text', text: String(text) })),
                },
              ],
            },
          }),
        });
      } catch (err) {
        throw new RetryableError(err.message);
      }
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw classifyHttp(res.status, body.error?.message ?? `WhatsApp ${res.status}`);
      return { providerMessageId: body.messages?.[0]?.id };
    },
  };
}
