import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { makeApp, hasDb, createUser } from './helpers/app.js';

describe.skipIf(!hasDb)('Interview schema constraints (H-10)', () => {
  const { prisma } = makeApp();
  let owner, location;
  const at = (h, m = 0) => new Date(Date.UTC(2031, 5, 1, h, m));
  const slot = (over) =>
    prisma.interviewSlot.create({
      data: {
        ownerUserId: owner.id,
        startsAt: at(4),
        endsAt: at(4, 30),
        mode: 'ON_SITE',
        officeLocationId: location.id,
        createdById: owner.id,
        ...over,
      },
    });

  beforeAll(async () => {
    owner = await createUser(prisma, `is-${randomUUID().slice(0, 6)}@example.test`);
    location =
      (await prisma.officeLocation.findFirst({ where: { deletedAt: null } })) ??
      (await prisma.officeLocation.create({
        data: { name: 'Test office', address: 'House 12, Road 5, Dhanmondi, Dhaka 1205' },
      }));
  });
  afterAll(() => prisma.$disconnect());

  it('the database refuses overlapping slots of one owner, but allows touching and cancelled ones', async () => {
    const first = await slot({});
    await expect(slot({ startsAt: at(4, 15), endsAt: at(4, 45) })).rejects.toThrow(/exclusion/i);
    await slot({ startsAt: at(4, 30), endsAt: at(5) }); // touching
    await prisma.interviewSlot.update({ where: { id: first.id }, data: { status: 'CANCELLED' } });
    await slot({ startsAt: at(4, 10), endsAt: at(4, 20) }); // cancelled one frees the time
  });

  it('checks place, link and length of a slot', async () => {
    await expect(
      slot({
        startsAt: at(8),
        endsAt: at(8, 30),
        mode: 'ONLINE',
        officeLocationId: null,
        meetingUrl: 'http://x.test',
      }),
    ).rejects.toThrow(/ck_slot_place/);
    await expect(
      slot({ startsAt: at(9), endsAt: at(9, 30), officeLocationId: null }),
    ).rejects.toThrow(/ck_slot_place/);
    await expect(slot({ startsAt: at(10), endsAt: at(15) })).rejects.toThrow(/ck_slot_time/);
  });
});
