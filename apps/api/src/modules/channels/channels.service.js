import { timingSafeEqual } from 'node:crypto';
import { AppError } from '../../lib/errors.js';
import { consumeToken, issueToken } from '../../lib/tokens.js';
import { audit } from '../audit/audit.service.js';

const LINK_TTL_MS = 15 * 60 * 1000;

const same = (a, b) => {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && timingSafeEqual(x, y);
};

/** A staff member's own channels: connecting Telegram, and the bot's side of the conversation (H-21). */
export function createChannelsService({ prisma, runtimeConfig, channels, logger }) {
  const bot = () => runtimeConfig.get('telegram');
  const botReady = async () => {
    const t = await bot();
    return Boolean(t.botToken && t.botUsername);
  };

  async function reply(chatId, text) {
    try {
      await channels?.TELEGRAM?.send({ chatId: String(chatId), text });
    } catch (err) {
      logger?.warn({ err: err.message }, 'telegram reply failed');
    }
  }

  async function list(ctx) {
    const links = await prisma.userChannelLink.findMany({ where: { userId: ctx.userId } });
    return {
      telegram: {
        available: await botReady(),
        connected: links.some((l) => l.channel === 'TELEGRAM' && l.isEnabled),
        disabled: links.some((l) => l.channel === 'TELEGRAM' && !l.isEnabled),
      },
    };
  }

  /** A 15-minute, single-use link: the bot gets `/start <token>` and knows which person is talking. */
  async function startTelegramLink(ctx) {
    if (!(await botReady())) throw new AppError('INTEGRATION_FAILED', 'Telegram is not set up yet');
    const raw = await prisma.$transaction((tx) =>
      issueToken(tx, {
        purpose: 'TELEGRAM_LINK',
        subjectType: 'USER',
        subjectId: ctx.userId,
        ttlMs: LINK_TTL_MS,
      }),
    );
    return {
      deepLink: `https://t.me/${(await bot()).botUsername}?start=${raw}`,
      expiresAt: new Date(Date.now() + LINK_TTL_MS),
    };
  }

  async function disconnect(ctx) {
    await prisma.$transaction(async (tx) => {
      const { count } = await tx.userChannelLink.deleteMany({
        where: { userId: ctx.userId, channel: 'TELEGRAM' },
      });
      if (count)
        await audit(tx, ctx, {
          action: 'channel.telegram_disconnect',
          entityType: 'User',
          entityId: ctx.userId,
        });
    });
  }

  async function connect(chatId, raw) {
    const token = await prisma.$transaction((tx) =>
      consumeToken(tx, { purpose: 'TELEGRAM_LINK', raw }),
    );
    if (!token)
      return reply(
        chatId,
        'This link has expired or was already used. Open SAF and press "Connect Telegram" again.',
      );
    const user = await prisma.user.findFirst({ where: { id: token.subjectId, status: 'ACTIVE' } });
    if (!user) return reply(chatId, 'This SAF account is not active.');
    const taken = await prisma.userChannelLink.findFirst({
      where: { channel: 'TELEGRAM', externalId: String(chatId), userId: { not: user.id } },
    });
    if (taken)
      return reply(chatId, 'This Telegram chat is already connected to another SAF account.');
    await prisma.$transaction(async (tx) => {
      await tx.userChannelLink.upsert({
        where: { userId_channel: { userId: user.id, channel: 'TELEGRAM' } },
        update: { externalId: String(chatId), isEnabled: true, linkedAt: new Date() },
        create: { userId: user.id, channel: 'TELEGRAM', externalId: String(chatId) },
      });
      await audit(
        tx,
        { userId: user.id },
        {
          action: 'channel.telegram_connect',
          entityType: 'User',
          entityId: user.id,
        },
      );
    });
    return reply(chatId, `Connected to SAF as ${user.name}. You'll get your daily tasks here.`);
  }

  async function stop(chatId) {
    const { count } = await prisma.userChannelLink.deleteMany({
      where: { channel: 'TELEGRAM', externalId: String(chatId) },
    });
    return reply(
      chatId,
      count
        ? 'Disconnected. You will not get messages here any more.'
        : 'This chat was not connected.',
    );
  }

  /** The webhook. Always resolves: Telegram retries anything but a 200, and a bad message must not loop. */
  async function handleUpdate(secretHeader, update) {
    const { webhookSecret } = await bot();
    if (!webhookSecret || !same(secretHeader, webhookSecret))
      throw new AppError('UNAUTHENTICATED', 'Bad webhook secret');
    try {
      const msg = update?.message;
      const chatId = msg?.chat?.id;
      const text = String(msg?.text ?? '').trim();
      if (!chatId || msg.chat.type !== 'private') return;
      const [command, arg] = text.split(/\s+/);
      if (command === '/start' && arg) await connect(chatId, arg);
      else if (command === '/start')
        await reply(
          chatId,
          'Open SAF, choose "Connect Telegram" in your profile menu and press the button to link this chat.',
        );
      else if (command === '/stop') await stop(chatId);
    } catch (err) {
      logger?.error({ err }, 'telegram webhook failed');
    }
  }

  return { list, startTelegramLink, disconnect, handleUpdate };
}
