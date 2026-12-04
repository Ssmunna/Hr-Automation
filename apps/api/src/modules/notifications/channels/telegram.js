import { PermanentError, classifyHttp, RetryableError } from './errors.js';

export function createTelegramAdapter({ token, fetchFn = fetch }) {
  return {
    async send({ chatId, text }) {
      if (!token) throw new PermanentError('Telegram bot token is not configured');
      let res;
      try {
        res = await fetchFn(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text }),
        });
      } catch (err) {
        throw new RetryableError(err.message);
      }
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw classifyHttp(res.status, body.description ?? `Telegram ${res.status}`);
      return { providerMessageId: String(body.result?.message_id) };
    },
  };
}
