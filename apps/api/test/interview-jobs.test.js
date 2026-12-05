import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { dhakaToday } from '@saf/schemas';
import { makeApp, hasDb, createUser, sessionCookie, post } from './helpers/app.js';
import { addDays, clock } from '../src/lib/time.js';
import { inviteToBook } from '../src/modules/interviews/invitations.service.js';
import { createInterviewJobs } from '../src/modules/interviews/interviews.jobs.js';

describe.skipIf(!hasDb)('Interview jobs (RJ-01 … RJ-04)', () => {
  const ctx = makeApp();
  const { app, prisma } = ctx;
  const run = randomUUID().slice(0, 6);
  const u = {};
  const c = {};
  let eng, formVersion, applicationVersion, location;
  const pushed = [];
  const jobs = createInterviewJobs({
    prisma,
    queues: { add: async (...args) => pushed.push(args), remove: async () => {} },
  });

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
  const bookReq = (token, slotId) => post(app, `/api/v1/public/book/${token}`).send({ slotId });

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

  const hoursAgo = (h) => new Date(Date.now() - h * 3600000);
  const reminderEvents = (applicationId) =>
    prisma.outboxEvent.count({
      where: { eventKey: 'interview.booking_reminder', entityId: applicationId },
    });

  beforeAll(async () => {
    eng = await prisma.department.upsert({
      where: { code: 'RJENG' },
      update: {},
      create: { code: 'RJENG', name: 'Engineering (jobs test)' },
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
      u[k] = await createUser(prisma, `rj-${k}-${run}@example.test`);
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

  it('RJ-01: one booking reminder after 48 h, with a link that works, and never twice', async () => {
    const j = await job();
    const fresh = await invited(j, 'Nusrat Jahan');
    const stale = await invited(j, 'Imran Hossain');
    await prisma.interviewInvitation.update({
      where: { id: fresh.invitation.id },
      data: { invitedAt: hoursAgo(47) },
    });
    await prisma.interviewInvitation.update({
      where: { id: stale.invitation.id },
      data: { invitedAt: hoursAgo(49) },
    });
    await jobs.bookingReminders();
    expect(await reminderEvents(fresh.a.id)).toBe(0);
    expect(await reminderEvents(stale.a.id)).toBe(1);
    await jobs.bookingReminders();
    expect(await reminderEvents(stale.a.id)).toBe(1);
    const ev = await prisma.outboxEvent.findFirstOrThrow({
      where: { eventKey: 'interview.booking_reminder', entityId: stale.a.id },
    });
    // the second link and the original both open the same booking page
    expect((await request(app).get(`/api/v1/public/book/${ev.payload.token}`)).status).toBe(200);
    expect((await request(app).get(`/api/v1/public/book/${stale.token}`)).status).toBe(200);
  });

  it('RJ-04: nothing is sent when the candidate booked meanwhile, or the link already expired', async () => {
    const j = await job();
    const a = await invited(j, 'Tasnim Rahman');
    await prisma.interviewInvitation.update({
      where: { id: a.invitation.id },
      data: { invitedAt: hoursAgo(50) },
    });
    expect((await bookReq(a.token, (await slot(u.int)).id)).status).toBe(201);
    await jobs.bookingReminders();
    expect(await reminderEvents(a.a.id)).toBe(0);
    const b = await invited(j, 'Late Candidate');
    await prisma.interviewInvitation.update({
      where: { id: b.invitation.id },
      data: { invitedAt: hoursAgo(200), expiresAt: hoursAgo(1) },
    });
    await jobs.bookingReminders();
    expect(await reminderEvents(b.a.id)).toBe(0);
  });

  it('RJ-02: an interview 23.5 h away is announced once to the candidate and the panel', async () => {
    const j = await job();
    const soon = await invited(j, 'Nusrat Jahan');
    const later = await invited(j, 'Far Away');
    const s1 = await slot(u.int);
    const s2 = await slot(u.int);
    await bookReq(soon.token, s1.id);
    await bookReq(later.token, s2.id);
    const move = (applicationId, hours) =>
      prisma.interview.updateMany({
        where: { applicationId },
        data: {
          startsAt: new Date(Date.now() + hours * 3600000),
          endsAt: new Date(Date.now() + (hours + 1) * 3600000),
        },
      });
    await move(soon.a.id, 23.5);
    await move(later.a.id, 20);
    await jobs.upcoming();
    await jobs.upcoming();
    const events = await prisma.outboxEvent.findMany({
      where: { eventKey: 'interview.upcoming', entityId: { in: [soon.a.id, later.a.id] } },
    });
    expect(events).toHaveLength(1);
    expect(events[0].entityId).toBe(soon.a.id);
    expect(events[0].payload.panelUserIds).toEqual([u.int.id]);
    expect(events[0].payload.candidate.email).toBeTruthy();
  });

  it('RJ-03: an unused invitation past its date expires and HR is asked what to do', async () => {
    const j = await job();
    const a = await invited(j, 'Nusrat Jahan');
    await prisma.interviewInvitation.update({
      where: { id: a.invitation.id },
      data: { invitedAt: hoursAgo(300), expiresAt: hoursAgo(2) },
    });
    await jobs.expireInvitations();
    expect(
      (await prisma.interviewInvitation.findUniqueOrThrow({ where: { id: a.invitation.id } }))
        .status,
    ).toBe('EXPIRED');
    expect(
      await prisma.reminder.count({
        where: {
          kind: 'invitation.expired',
          entityId: a.a.id,
          recipientUserId: u.hr.id,
          status: 'ACTIVE',
        },
      }),
    ).toBe(1);
    expect((await prisma.application.findUniqueOrThrow({ where: { id: a.a.id } })).status).toBe(
      'INTERVIEW_INVITED',
    );
    await jobs.expireInvitations();
    expect(
      await prisma.reminder.count({
        where: {
          kind: 'invitation.expired',
          entityId: a.a.id,
          recipientUserId: u.hr.id,
          status: 'ACTIVE',
        },
      }),
    ).toBe(1); // a second run adds nothing
    // an invitation that is still valid stays open
    const ok = await invited(j, 'Still Valid');
    await jobs.expireInvitations();
    expect(
      (await prisma.interviewInvitation.findUniqueOrThrow({ where: { id: ok.invitation.id } }))
        .status,
    ).toBe('OPEN');
    // HR can re-invite from there
    const re = await post(app, `/api/v1/applications/${a.a.id}/reinvite`, c.hr).send({
      round: 'FIRST',
      reason: 'Link had expired',
    });
    expect(re.status).toBe(201);
  });

  it('the completion sweep pushes an overdue interview again, and leaves finished ones alone', async () => {
    const j = await job();
    const late = await invited(j, 'Nusrat Jahan');
    await bookReq(late.token, (await slot(u.int)).id);
    const interview = await prisma.interview.findFirstOrThrow({
      where: { applicationId: late.a.id },
    });
    await prisma.interview.update({
      where: { id: interview.id },
      data: { startsAt: hoursAgo(2), endsAt: hoursAgo(1) },
    });
    pushed.length = 0;
    const before = await jobs.completeSweep();
    expect(before.pushed).toBeGreaterThanOrEqual(1);
    expect(pushed.some(([, , data]) => data.id)).toBe(true);
    await prisma.scheduledAction.update({
      where: { idempotencyKey: `interview.complete:${interview.id}` },
      data: { status: 'DONE' },
    });
    pushed.length = 0;
    const own = (
      await prisma.scheduledAction.findUniqueOrThrow({
        where: { idempotencyKey: `interview.complete:${interview.id}` },
      })
    ).id;
    await jobs.completeSweep();
    expect(pushed.some(([, , data]) => data.id === own)).toBe(false);
  });
});
