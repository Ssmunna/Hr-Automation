import { describe, it, expect, afterAll } from 'vitest';
import { PrismaClient } from '@prisma/client';

// Needs a migrated and seeded database (DATABASE_URL); skipped locally when none is configured.
describe.skipIf(!process.env.DATABASE_URL)('core schema (SE-01, FB-06)', () => {
  const prisma = new PrismaClient();
  afterAll(() => prisma.$disconnect());

  it('SE-01: audit_logs rejects UPDATE and DELETE', async () => {
    const row = await prisma.auditLog.create({
      data: { actorType: 'SYSTEM', action: 'test.audit', entityType: 'TEST', entityId: 'test-1' },
    });
    await expect(
      prisma.$executeRaw`UPDATE audit_logs SET action = 'x' WHERE id = ${row.id}`,
    ).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRaw`DELETE FROM audit_logs WHERE id = ${row.id}`).rejects.toThrow(
      /append-only/,
    );
  });

  it('FB-06: fields and snapshot of a published version cannot change', async () => {
    const v = await prisma.formVersion.findFirstOrThrow({
      where: { status: 'PUBLISHED' },
      include: { fields: true },
    });
    await expect(
      prisma.$executeRaw`UPDATE form_fields SET label = 'x' WHERE id = ${v.fields[0].id}::uuid`,
    ).rejects.toThrow(/cannot change/);
    await expect(
      prisma.$executeRaw`UPDATE form_versions SET snapshot = '{}'::jsonb WHERE id = ${v.id}::uuid`,
    ).rejects.toThrow(/cannot change/);
  });

  it('only one PUBLISHED version per form; every default form is published', async () => {
    const forms = await prisma.formDefinition.findMany({
      where: { NOT: { key: { startsWith: 'test.' } } },
      include: { versions: true },
    });
    expect(forms.map((f) => f.key)).toEqual(
      expect.arrayContaining([
        'application.default',
        'interview_feedback.default',
        'tech_review.default',
        'enrollment.default',
      ]),
    );
    for (const f of forms)
      expect(f.versions.filter((v) => v.status === 'PUBLISHED')).toHaveLength(1);
  });

  it('emails are case-insensitive', async () => {
    const u = await prisma.user.findFirstOrThrow();
    const found = await prisma.user.findUnique({ where: { email: u.email.toUpperCase() } });
    expect(found?.id).toBe(u.id);
  });

  it('every role has permissions; WhatsApp rules are seeded disabled and Telegram only ever targets staff', async () => {
    const roles = await prisma.role.findMany({
      include: { _count: { select: { permissions: true } } },
    });
    expect(roles).toHaveLength(9);
    for (const r of roles) expect(r._count.permissions).toBeGreaterThan(0);
    const notTest = { NOT: { eventKey: { startsWith: 'test.' } } };
    const whatsapp = await prisma.notificationRule.count({
      where: { channel: 'WHATSAPP', isEnabled: true, ...notTest },
    });
    expect(whatsapp).toBe(0);
    const candidateTelegram = await prisma.notificationRule.count({
      where: { channel: 'TELEGRAM', audience: 'CANDIDATE', ...notTest },
    });
    expect(candidateTelegram).toBe(0);
  });
});
