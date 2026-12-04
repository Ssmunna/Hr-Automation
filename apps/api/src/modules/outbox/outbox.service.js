const BATCH = 100;
const PRUNE_AFTER_MS = 30 * 24 * 3600 * 1000;

export function createOutboxService({ prisma, queues }) {
  return {
    /**
     * Hands pending outbox rows to the notification dispatcher. The row is only marked dispatched after the job
     * is queued; a crash in between re-queues the same jobId, which BullMQ collapses.
     */
    async relay() {
      return prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw`
          SELECT id FROM outbox_events WHERE dispatched_at IS NULL ORDER BY id LIMIT ${BATCH} FOR UPDATE SKIP LOCKED`;
        for (const { id } of rows) {
          try {
            await queues.add(
              'notifications',
              'dispatch',
              { outboxId: String(id) },
              { jobId: `outbox-${id}` },
            );
            await tx.outboxEvent.update({ where: { id }, data: { dispatchedAt: new Date() } });
          } catch (err) {
            await tx.outboxEvent.update({
              where: { id },
              data: { attempts: { increment: 1 }, lastError: String(err.message).slice(0, 1000) },
            });
          }
        }
        return rows.length;
      });
    },

    async prune(now = new Date()) {
      const { count } = await prisma.outboxEvent.deleteMany({
        where: { dispatchedAt: { lt: new Date(now.getTime() - PRUNE_AFTER_MS) } },
      });
      return count;
    },
  };
}
