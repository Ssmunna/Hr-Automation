import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { dhakaToday } from '@saf/schemas';
import { makeApp, hasDb, createUser, sessionCookie, post, CSRF } from './helpers/app.js';
import { addDays, clock } from '../src/lib/time.js';
import { inviteToBook } from '../src/modules/interviews/invitations.service.js';
import { getActionType } from '../src/modules/scheduler/types.js';
import '../src/modules/interviews/interviews.actions.js';
import { buildIcs } from '../src/lib/ics.js';

describe('ics', () => {
  it('builds a valid calendar file with escaped text and folded long lines', () => {
    const text = buildIcs({
      uid: 'inv-1',
      sequence: 2,
      startsAt: '2026-12-10T05:00:00.000Z',
      endsAt: '2026-12-10T06:00:00.000Z',
      summary: 'Interview, Backend; Engineer',
      location: 'x'.repeat(200),
      stamp: new Date('2026-12-04T00:00:00Z'),
    });
    expect(text).toContain('METHOD:REQUEST');
    expect(text).toContain('UID:inv-1@saf');
    expect(text).toContain('SEQUENCE:2');
    expect(text).toContain('DTSTART:20261210T050000Z');
    expect(text).toContain('SUMMARY:Interview\\, Backend\\; Engineer');
    for (const line of text.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(
      buildIcs({
        uid: 'a',
        method: 'CANCEL',
        startsAt: new Date(),
        endsAt: new Date(),
        summary: 's',
      }),
    ).toContain('STATUS:CANCELLED');
  });
});

describe.skipIf(!hasDb)('Interview booking (BK-01 … BK-09, AS-04)', () => {
  const ctx = makeApp();
  const { app, prisma } = ctx;
  const run = randomUUID().slice(0, 6);
  const u = {};
  const c = {};
  let eng, formVersion, applicationVersion, location;

  const only = async (user, key, departmentId = null) => {
    await prisma.userRole.deleteMany({ where: { userId: user.id } });
    await prisma.userRole.create({
      data: {
        userId: user.id,
        roleId: (await prisma.role.findUniqueOrThrow({ where: { key } })).id,
        departmentId,
      },
    });
  };
  async function circular() {
    const made = await post(app, '/api/v1/circulars', c.hr).send({
      versionId: formVersion.id,
      departmentId: eng.id,
      answers: {
        title: `Booking Test ${run}`,
        work_mode: 'ON_SITE',
        employment_type: 'FULL_TIME',
        vacancies: 2,
        deadline: addDays(dhakaToday(), 10),
        qualifications: 'BSc',
        responsibilities: 'Build',
      },
    });
    await post(app, `/api/v1/circulars/${made.body.data.id}/submit`, c.hr).send({});
    await post(app, `/api/v1/circulars/${made.body.data.id}/approve`, c.hr).send({});
    await prisma.circularAssignment.createMany({
      data: [u.sorter, u.sorter2].map((s) => ({
        circularId: made.body.data.id,
        userId: s.id,
        role: 'CV_SORTER',
        assignedById: u.hr.id,
      })),
    });
    return made.body.data;
  }
  async function application(job, name = 'Rafi Ahmed', over = {}) {
    const person = await prisma.candidate.create({
      data: {
        fullName: name,
        email: `s-${randomUUID().slice(0, 8)}@example.test`,
        phone: '+8801700000000',
      },
    });
    const sub = await prisma.formSubmission.create({
      data: {
        versionId: applicationVersion.id,
        subjectType: 'APPLICATION',
        subjectId: randomUUID(),
        answers: {
          full_name: name,
          email: person.email,
          experience_years: 3,
          education_degree: 'BSc in CSE',
          education_institute: 'BUET',
          education_year: 2019,
          can_join_immediately: 'yes',
        },
      },
    });
    return prisma.application.create({
      data: {
        circularId: job.id,
        candidateId: person.id,
        submissionId: sub.id,
        expectedSalary: '50000',
        ...over,
      },
    });
  }

  let n = 0;
  const slot = (owner, over = {}) => {
    // two hours apart from a day and a half ahead: inside the booking window, never overlapping
    const startsAt = new Date(Date.now() + 36 * 3600000 + n++ * 2 * 3600000);
    startsAt.setUTCMinutes(0, 0, 0);
    return prisma.interviewSlot.create({
      data: {
        ownerUserId: owner.id,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 3600000),
        mode: 'ON_SITE',
        officeLocationId: location.id,
        createdById: owner.id,
        ...over,
      },
    });
  };
  const get = (token, path = '') => request(app).get(`/api/v1/public/book/${token}${path}`);
  const bookReq = (token, slotId) => post(app, `/api/v1/public/book/${token}`).send({ slotId });
  const statusOf = async (id) =>
    (await prisma.application.findUniqueOrThrow({ where: { id } })).status;

  /** an invited candidate on a circular with the interviewer assigned */
  async function invited(job, name = 'Rafi Ahmed') {
    const a = await application(job, name);
    await prisma.application.update({ where: { id: a.id }, data: { status: 'INTERVIEW_INVITED' } });
    const full = await prisma.application.findUniqueOrThrow({
      where: { id: a.id },
      include: { candidate: true, circular: { include: { department: true } } },
    });
    const { invitation, token } = await prisma.$transaction((tx) =>
      inviteToBook(
        tx,
        { userId: u.hr.id },
        { application: full, candidate: full.candidate, circular: full.circular },
      ),
    );
    return { a, invitation, token };
  }
  async function job({ tech = false } = {}) {
    const made = await circular();
    if (tech) await prisma.circular.update({ where: { id: made.id }, data: { isTechRole: true } });
    await prisma.circularAssignment.create({
      data: { circularId: made.id, userId: u.int.id, role: 'INTERVIEWER', assignedById: u.hr.id },
    });
    if (tech)
      await prisma.circularAssignment.create({
        data: {
          circularId: made.id,
          userId: u.tech.id,
          role: 'TECH_REVIEWER',
          assignedById: u.hr.id,
        },
      });
    return made;
  }

  beforeAll(async () => {
    eng = await prisma.department.upsert({
      where: { code: 'BKENG' },
      update: {},
      create: { code: 'BKENG', name: 'Engineering (booking test)' },
    });
    location =
      (await prisma.officeLocation.findFirst({ where: { deletedAt: null } })) ??
      (await prisma.officeLocation.create({
        data: { name: 'Test office', address: 'House 12, Road 5, Dhanmondi, Dhaka 1205' },
      }));
    formVersion = await prisma.formVersion.findFirstOrThrow({
      where: { status: 'PUBLISHED', form: { key: 'circular.default' } },
    });
    applicationVersion = await prisma.formVersion.findFirstOrThrow({
      where: { status: 'PUBLISHED', form: { key: 'application.default' } },
    });
    for (const k of ['hr', 'sorter', 'sorter2', 'int', 'int2', 'tech', 'ceo'])
      u[k] = await createUser(prisma, `bk-${k}-${run}@example.test`);
    await only(u.hr, 'HR');
    await only(u.ceo, 'CEO');
    await only(u.sorter, 'CV_SORTER', eng.id);
    await only(u.sorter2, 'CV_SORTER', eng.id);
    await only(u.int, 'INTERVIEWER', eng.id);
    await only(u.int2, 'INTERVIEWER', eng.id);
    await only(u.tech, 'TECH_REVIEWER');
    await ctx.access.invalidateAll();
    for (const k of Object.keys(u)) c[k] = await sessionCookie(ctx, u[k].id);
  });
  afterAll(() => {
    clock.reset();
    return prisma.$disconnect();
  });

  it('BK-01: the booking page lists exactly the slots this candidate may book', async () => {
    const j = await job();
    const other = await job();
    const { token, invitation } = await invited(j);
    const ok1 = await slot(u.int);
    const ok2 = await slot(u.int, { circularId: j.id });
    await slot(u.int2); // owner not assigned to this circular
    await slot(u.int, { round: 'FINAL' });
    await slot(u.int, { status: 'BOOKED' });
    await slot(u.int, { circularId: other.id });
    const soon = new Date(Date.now() + 6 * 3600000);
    await slot(u.int, { startsAt: soon, endsAt: new Date(soon.getTime() + 1800000) });
    const late = new Date(invitation.expiresAt.getTime() + 86400000);
    await slot(u.int, { startsAt: late, endsAt: new Date(late.getTime() + 1800000) });
    const res = await get(token);
    expect(res.status).toBe(200);
    expect(res.body.data.slots.map((s) => s.id).sort()).toEqual([ok1.id, ok2.id].sort());
    expect(res.body.data).toMatchObject({ round: 'FIRST', booking: null, circularTitle: j.title });
    expect(res.body.data.slots[0].locationName).toBeTruthy();
    expect(JSON.stringify(res.body)).not.toContain('meetingUrl');
    expect(JSON.stringify(res.body)).not.toContain('ownerName');
  });

  it('BK-04: booking moves everything and schedules completion and the emails', async () => {
    const j = await job();
    const { a, token, invitation } = await invited(j);
    const s = await slot(u.int);
    const res = await bookReq(token, s.id);
    expect(res.status).toBe(201);
    expect(res.body.data.manageUrl).toBe(`/book/${token}/manage`);
    const interview = await prisma.interview.findFirstOrThrow({ where: { applicationId: a.id } });
    expect(interview).toMatchObject({ status: 'BOOKED', round: 'FIRST', slotId: s.id });
    expect(interview.startsAt.toISOString()).toBe(s.startsAt.toISOString());
    expect((await prisma.interviewSlot.findUniqueOrThrow({ where: { id: s.id } })).status).toBe(
      'BOOKED',
    );
    expect(
      (await prisma.interviewInvitation.findUniqueOrThrow({ where: { id: invitation.id } })).status,
    ).toBe('BOOKED');
    expect(await statusOf(a.id)).toBe('INTERVIEW_BOOKED');
    const action = await prisma.scheduledAction.findUniqueOrThrow({
      where: { idempotencyKey: `interview.complete:${interview.id}` },
    });
    expect(action.runAt.toISOString()).toBe(s.endsAt.toISOString());
    expect(
      await prisma.outboxEvent.count({ where: { eventKey: 'interview.booked', entityId: a.id } }),
    ).toBe(1);
    const panelEvent = await prisma.outboxEvent.findFirstOrThrow({
      where: { eventKey: 'interview.panel_booked', entityId: a.id },
    });
    expect(panelEvent.payload.panelUserIds).toEqual([u.int.id]);
    expect(JSON.stringify(panelEvent.payload)).not.toContain(token);
    const panel = await prisma.interviewPanelMember.findMany({
      where: { interviewId: interview.id },
    });
    expect(panel.map((p) => [p.userId, p.role])).toEqual([[u.int.id, 'OWNER']]);
    // the page now shows the booking, and the calendar file
    const view = await get(token);
    expect(view.body.data.booking.interviewId).toBe(interview.id);
    expect(view.body.data.canChange).toBe(true);
    const ics = await get(token, '/ics');
    expect(ics.status).toBe(200);
    expect(ics.headers['content-type']).toContain('text/calendar');
    expect(ics.text).toContain(`UID:${invitation.id}@saf`);
    // already booked
    const again = await bookReq(token, (await slot(u.int)).id);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('INVALID_STATE');
  });

  it('BK-02: two candidates racing for one slot — one wins, the other gets SLOT_TAKEN with fresh slots', async () => {
    const j = await job();
    const one = await invited(j, 'Nusrat Jahan');
    const two = await invited(j, 'Imran Hossain');
    const s = await slot(u.int);
    const spare = await slot(u.int);
    const [r1, r2] = await Promise.all([bookReq(one.token, s.id), bookReq(two.token, s.id)]);
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);
    const loser = r1.status === 409 ? r1 : r2;
    expect(loser.body.error.details.reason).toBe('SLOT_TAKEN');
    const fresh = loser.body.error.details.slots.map((x) => x.id);
    expect(fresh).toContain(spare.id);
    expect(fresh).not.toContain(s.id);
    expect(await prisma.interview.count({ where: { slotId: s.id, status: 'BOOKED' } })).toBe(1);
  });

  it('BK-03: the same candidate booking twice in parallel gets one interview', async () => {
    const j = await job();
    const { a, token } = await invited(j);
    const s1 = await slot(u.int);
    const s2 = await slot(u.int);
    const [r1, r2] = await Promise.all([bookReq(token, s1.id), bookReq(token, s2.id)]);
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);
    expect(await prisma.interview.count({ where: { applicationId: a.id, status: 'BOOKED' } })).toBe(
      1,
    );
    expect(
      await prisma.interviewSlot.count({ where: { id: { in: [s1.id, s2.id] }, status: 'BOOKED' } }),
    ).toBe(1);
  });

  it('BK-05: a tech circular puts every tech reviewer on the panel', async () => {
    const j = await job({ tech: true });
    const { a, token } = await invited(j);
    expect((await bookReq(token, (await slot(u.int)).id)).status).toBe(201);
    const interview = await prisma.interview.findFirstOrThrow({ where: { applicationId: a.id } });
    const panel = await prisma.interviewPanelMember.findMany({
      where: { interviewId: interview.id },
    });
    expect(panel.map((p) => `${p.role}:${p.userId}`).sort()).toEqual(
      [`OWNER:${u.int.id}`, `TECH_REVIEWER:${u.tech.id}`].sort(),
    );
  });

  it('BK-06: the candidate can cancel up to the cutoff, not after', async () => {
    const j = await job();
    const early = await invited(j);
    const s = await slot(u.int);
    await bookReq(early.token, s.id);
    const interview = await prisma.interview.findFirstOrThrow({
      where: { applicationId: early.a.id },
    });
    await prisma.interview.update({
      where: { id: interview.id },
      data: { startsAt: new Date(Date.now() + 13 * 3600000) },
    });
    const ok = await post(app, `/api/v1/public/book/${early.token}/cancel`).send({});
    expect(ok.status).toBe(200);
    expect((await prisma.interview.findUniqueOrThrow({ where: { id: interview.id } })).status).toBe(
      'CANCELLED',
    );
    expect((await prisma.interviewSlot.findUniqueOrThrow({ where: { id: s.id } })).status).toBe(
      'OPEN',
    );
    expect(await statusOf(early.a.id)).toBe('INTERVIEW_INVITED');
    expect(
      (await prisma.interviewInvitation.findUniqueOrThrow({ where: { id: early.invitation.id } }))
        .status,
    ).toBe('OPEN');
    const action = await prisma.scheduledAction.findUniqueOrThrow({
      where: { idempotencyKey: `interview.complete:${interview.id}` },
    });
    expect(action.status).toBe('CANCELLED');
    expect(
      await prisma.outboxEvent.count({
        where: { eventKey: 'interview.panel_cancelled', entityId: early.a.id },
      }),
    ).toBe(1);
    // the same link books again
    expect((await bookReq(early.token, s.id)).status).toBe(201);

    const late = await invited(j, 'Tasnim Rahman');
    await bookReq(late.token, (await slot(u.int)).id);
    const li = await prisma.interview.findFirstOrThrow({ where: { applicationId: late.a.id } });
    await prisma.interview.update({
      where: { id: li.id },
      data: { startsAt: new Date(Date.now() + 11 * 3600000) },
    });
    const no = await post(app, `/api/v1/public/book/${late.token}/cancel`).send({});
    expect(no.status).toBe(409);
    expect(no.body.error.code).toBe('INVALID_STATE');
    expect((await get(late.token, '/manage')).body.data.canChange).toBe(false);
  });

  it('BK-07: reschedule replaces the interview, frees the old slot and keeps one calendar event', async () => {
    const j = await job();
    const { a, token, invitation } = await invited(j);
    const s1 = await slot(u.int);
    const s2 = await slot(u.int);
    await bookReq(token, s1.id);
    const first = await prisma.interview.findFirstOrThrow({ where: { applicationId: a.id } });
    const res = await post(app, `/api/v1/public/book/${token}/reschedule`).send({ slotId: s2.id });
    expect(res.status).toBe(200);
    const old = await prisma.interview.findUniqueOrThrow({ where: { id: first.id } });
    expect(old.status).toBe('RESCHEDULED');
    const now = await prisma.interview.findFirstOrThrow({
      where: { applicationId: a.id, status: 'BOOKED' },
    });
    expect(now.replacesInterviewId).toBe(first.id);
    expect(now.slotId).toBe(s2.id);
    expect((await prisma.interviewSlot.findUniqueOrThrow({ where: { id: s1.id } })).status).toBe(
      'OPEN',
    );
    expect((await prisma.interviewSlot.findUniqueOrThrow({ where: { id: s2.id } })).status).toBe(
      'BOOKED',
    );
    expect(await statusOf(a.id)).toBe('INTERVIEW_BOOKED');
    expect(
      (
        await prisma.scheduledAction.findUniqueOrThrow({
          where: { idempotencyKey: `interview.complete:${first.id}` },
        })
      ).status,
    ).toBe('CANCELLED');
    expect(
      await prisma.scheduledAction.count({
        where: { idempotencyKey: `interview.complete:${now.id}` },
      }),
    ).toBe(1);
    const ev = await prisma.outboxEvent.findFirstOrThrow({
      where: { eventKey: 'interview.rescheduled', entityId: a.id },
    });
    expect(ev.payload.previousStartsAt).toBe(s1.startsAt.toISOString());
    expect(ev.payload.sequence).toBe(1);
    const ics = await get(token, '/ics');
    expect(ics.text).toContain(`UID:${invitation.id}@saf`);
    expect(ics.text).toContain('SEQUENCE:1');
  });

  it('BK-08: an expired, unknown or revoked link answers 410', async () => {
    const j = await job();
    const { token, invitation: made } = await invited(j);
    const invitation = await prisma.interviewInvitation.findUniqueOrThrow({
      where: { id: made.id },
    });
    expect((await get('x'.repeat(30))).status).toBe(410);
    await prisma.actionToken.update({
      where: { id: invitation.tokenId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect((await get(token)).status).toBe(410);
    expect((await bookReq(token, randomUUID())).status).toBe(410);
    const fresh = await invited(j, 'Another Person');
    await prisma.interviewInvitation.update({
      where: { id: fresh.invitation.id },
      data: { status: 'REVOKED' },
    });
    expect((await get(fresh.token)).status).toBe(410);
  });

  it('BK-09: at the end time the interview completes and each panel member gets a feedback task', async () => {
    const j = await job({ tech: true });
    const { a, token } = await invited(j);
    await bookReq(token, (await slot(u.int)).id);
    const interview = await prisma.interview.findFirstOrThrow({ where: { applicationId: a.id } });
    const action = await prisma.scheduledAction.findUniqueOrThrow({
      where: { idempotencyKey: `interview.complete:${interview.id}` },
    });
    const handler = getActionType('interview.complete').handler;
    await handler(action, { prisma });
    expect((await prisma.interview.findUniqueOrThrow({ where: { id: interview.id } })).status).toBe(
      'COMPLETED',
    );
    expect(await statusOf(a.id)).toBe('INTERVIEWED');
    const tasks = await prisma.reminder.findMany({
      where: { kind: 'feedback.submit', entityId: interview.id },
    });
    expect(tasks.map((t) => t.recipientUserId).sort()).toEqual([u.int.id, u.tech.id].sort());
    expect(
      await prisma.outboxEvent.count({
        where: { eventKey: 'interview.feedback_requested', entityId: interview.id },
      }),
    ).toBe(1);
    await handler(action, { prisma }); // running twice changes nothing
    expect(
      await prisma.reminder.count({ where: { kind: 'feedback.submit', entityId: interview.id } }),
    ).toBe(2);
  });

  it('AS-04: an interviewer with a booked future interview cannot be removed from the circular', async () => {
    const j = await job();
    const { token } = await invited(j);
    await bookReq(token, (await slot(u.int)).id);
    const assignment = await prisma.circularAssignment.findFirstOrThrow({
      where: { circularId: j.id, userId: u.int.id, role: 'INTERVIEWER' },
    });
    const res = await request(app)
      .delete(`/api/v1/circulars/${j.id}/assignments/${assignment.id}`)
      .set(CSRF)
      .set('Cookie', c.hr);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_STATE');
  });
});
