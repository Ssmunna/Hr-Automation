import { createHash } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { PERMISSIONS } from './permissions.js';
import { ROLES } from './roles.js';
import { SETTINGS } from './settings.js';
import { HOLIDAYS } from './holidays.js';
import { EVENTS } from './events.js';
import { TEMPLATES, LAYOUT_EMAIL, SHARE_TEMPLATES, WHATSAPP_TEMPLATES } from './templates.js';
import { FORMS } from './forms.js';
import { issueToken } from '../../src/lib/tokens.js';

const prisma = new PrismaClient();

async function seedAccess() {
  const idByKey = new Map();
  for (const [module, keys] of Object.entries(PERMISSIONS)) {
    for (const key of keys) {
      const p = await prisma.permission.upsert({
        where: { key },
        update: { module },
        create: { key, module, description: key },
      });
      idByKey.set(key, p.id);
    }
  }
  for (const r of ROLES) {
    const role = await prisma.role.upsert({
      where: { key: r.key },
      update: { name: r.name, scope: r.scope, description: r.description },
      create: { key: r.key, name: r.name, scope: r.scope, description: r.description },
    });
    await prisma.rolePermission.createMany({
      data: r.permissions.map((k) => ({ roleId: role.id, permissionId: idByKey.get(k) })),
      skipDuplicates: true,
    });
  }
}

async function seedAdmin() {
  const email = process.env.SEED_ADMIN_EMAIL;
  if (!email) throw new Error('SEED_ADMIN_EMAIL is required');
  const user = await prisma.user.upsert({
    where: { email },
    update: {},
    create: { email, name: 'Admin', status: 'INVITED' },
  });
  const admin = await prisma.role.findUniqueOrThrow({ where: { key: 'ADMIN' } });
  if (user.status === 'INVITED' && process.env.APP_URL) {
    const raw = await issueToken(prisma, {
      purpose: 'STAFF_INVITE',
      subjectType: 'USER',
      subjectId: user.id,
    });
    console.log(
      `Admin invite link (shown once, valid 24 h): ${process.env.APP_URL}/set-password/${raw}`,
    );
  }
  const has = await prisma.userRole.findFirst({
    where: { userId: user.id, roleId: admin.id, departmentId: null },
  });
  if (!has) await prisma.userRole.create({ data: { userId: user.id, roleId: admin.id } });
  return user;
}

async function seedConfig() {
  for (const [key, value] of Object.entries(SETTINGS)) {
    await prisma.setting.upsert({ where: { key }, update: {}, create: { key, value } }); // never overwrite an admin's edit
  }
  for (const h of HOLIDAYS) {
    await prisma.holiday.upsert({
      where: { date: new Date(h.date) },
      update: {},
      create: { date: new Date(h.date), name: h.name },
    });
  }
}

async function seedNotifications() {
  for (const e of EVENTS) {
    await prisma.notificationEvent.upsert({
      where: { key: e.key },
      update: { name: e.name, category: e.category },
      create: { key: e.key, name: e.name, category: e.category },
    });
    for (const r of e.rules) {
      await prisma.notificationRule.upsert({
        where: {
          eventKey_audience_channel: { eventKey: e.key, audience: r.audience, channel: r.channel },
        },
        update: {},
        create: { eventKey: e.key, ...r },
      });
    }
  }
}

async function seedTemplate(t, authorId) {
  const exists = await prisma.messageTemplate.findUnique({ where: { key: t.key } });
  if (exists) return;
  await prisma.messageTemplate.create({
    data: {
      key: t.key,
      name: t.name,
      category: t.category,
      eventKey: t.eventKey ?? null,
      channel: t.channel,
      versions: {
        create: {
          version: 1,
          status: 'PUBLISHED',
          subject: t.subject ?? null,
          bodyHtml: t.bodyHtml ?? null,
          bodyText: t.bodyText ?? null,
          waTemplateName: t.waTemplateName ?? null,
          waLanguage: t.waLanguage ?? null,
          waParams: t.waParams ?? undefined,
          changeNote: 'Initial version',
          createdById: authorId,
          publishedAt: new Date(),
        },
      },
    },
  });
}

async function seedForm(def, authorId) {
  const exists = await prisma.formDefinition.findUnique({ where: { key: def.key } });
  if (exists) return;
  const fields = def.fields.map((fl, i) => ({ ...fl, position: i + 1 }));
  const snapshot = {
    fields: fields.map(({ key, label, type, required, config, isSensitive, systemKey }) => ({
      key,
      label,
      type,
      required,
      config,
      isSensitive,
      systemKey,
    })),
  };
  const snapshotHash = createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
  await prisma.$transaction(async (tx) => {
    const form = await tx.formDefinition.create({
      data: { key: def.key, name: def.name, purpose: def.purpose },
    });
    const version = await tx.formVersion.create({
      data: { formId: form.id, version: 1, status: 'DRAFT', createdById: authorId },
    });
    await tx.formField.createMany({ data: fields.map((fl) => ({ ...fl, versionId: version.id })) });
    await tx.formVersion.update({
      where: { id: version.id },
      data: {
        status: 'PUBLISHED',
        snapshot,
        snapshotHash,
        publishedById: authorId,
        publishedAt: new Date(),
        changeNote: 'Initial version',
      },
    });
  });
}

async function main() {
  await seedAccess();
  const admin = await seedAdmin();
  await seedConfig();
  await seedNotifications();
  await seedTemplate(LAYOUT_EMAIL, admin.id);
  for (const t of [...TEMPLATES, ...SHARE_TEMPLATES, ...WHATSAPP_TEMPLATES])
    await seedTemplate(t, admin.id);
  for (const f of FORMS) await seedForm(f, admin.id);
  console.log('seed done');
}

main().finally(() => prisma.$disconnect());
