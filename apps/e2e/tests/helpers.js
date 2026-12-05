import { expect, request as pwRequest } from '@playwright/test';

export const BASE = 'http://127.0.0.1:4010';
export const PASSWORD = 'correct horse battery';
const X = { 'X-Requested-With': 'saf-web' };

async function call(path, body, method = 'POST') {
  const res = await fetch(`${BASE}/__test${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!res.ok) throw new Error(`/__test${path} → ${res.status} ${await res.text()}`);
  return res.json();
}

/** The server's controls: demo data, the fake clock, queued work and the mail recorder. */
export const ctl = {
  seed: () => call('/seed', {}),
  setClock: (iso) => call('/clock', { set: iso }),
  advance: (hours) => call('/clock', { advanceMs: Math.round(hours * 3600_000) }),
  now: async () => new Date((await call('/state', undefined, 'GET')).now),
  drain: () => call('/drain', {}),
  runJob: (queue, name, data) => call('/job', { queue, name, data }),
  resetMail: () => call('/mail/reset', {}),
  resetLimits: () => call('/limits/reset', {}),
  mail: async (to, subject) => {
    const q = new URLSearchParams({ ...(to ? { to } : {}), ...(subject ? { subject } : {}) });
    return call(`/mail?${q}`, undefined, 'GET');
  },
  telegram: () => call('/telegram', undefined, 'GET'),
};

/** Waits (draining queued work) until a message to `to` with `subject` exists, and returns the newest one. */
export async function mailTo(to, subject) {
  let found;
  await expect
    .poll(
      async () => {
        await ctl.drain();
        found = (await ctl.mail(to, subject))[0];
        return Boolean(found);
      },
      { message: `email "${subject}" to ${to}`, timeout: 15_000 },
    )
    .toBe(true);
  return found;
}

/** The first link in an email that matches `pattern`. */
export const linkIn = (message, pattern) => {
  const m = new RegExp(`https?://[^"'\\s<]*${pattern}[^"'\\s<]*`).exec(
    `${message.html ?? ''} ${message.text ?? ''}`,
  );
  if (!m) throw new Error(`no link matching ${pattern} in "${message.subject}"`);
  return m[0].replace(/&amp;/g, '&');
};
export const pathOf = (url) => new URL(url).pathname + new URL(url).search;

/** A signed-in API client for one demo person (their own cookie jar). */
export class Actor {
  static async login(email) {
    await ctl.resetLimits();
    const ctx = await pwRequest.newContext({ baseURL: BASE, extraHTTPHeaders: X });
    const res = await ctx.post('/api/v1/auth/login', { data: { email, password: PASSWORD } });
    if (!res.ok()) throw new Error(`login ${email} → ${res.status()} ${await res.text()}`);
    return new Actor(ctx, email);
  }
  constructor(ctx, email) {
    this.ctx = ctx;
    this.email = email;
  }
  async json(res) {
    const text = await res.text();
    return {
      status: res.status(),
      body: text ? JSON.parse(text) : null,
      data: text ? JSON.parse(text).data : null,
    };
  }
  get = async (path) => this.json(await this.ctx.get(`/api/v1${path}`));
  post = async (path, data = {}, headers = {}) =>
    this.json(await this.ctx.post(`/api/v1${path}`, { data, headers }));
  put = async (path, data = {}) => this.json(await this.ctx.put(`/api/v1${path}`, { data }));
  patch = async (path, data = {}) => this.json(await this.ctx.patch(`/api/v1${path}`, { data }));
  del = async (path) => this.json(await this.ctx.delete(`/api/v1${path}`));
  /** Same data, same cookie, for the browser: opens a page already signed in as this person. */
  async page(browser, opts = {}) {
    const context = await browser.newContext({ baseURL: BASE, ...opts });
    const state = await this.ctx.storageState();
    await context.addCookies(state.cookies);
    return { context, page: await context.newPage() };
  }
}

/** A circular created and published through the API, with the people assigned. Returns ids and the public slug. */
export async function publishCircular(
  { karim, hr },
  { departmentId, title, tech = false, sorters = [], interviewers = [], reviewers = [] },
) {
  const form = (await karim.get('/circulars/form')).data;
  const deadline = new Date(Date.now() + 40 * 86400_000).toISOString().slice(0, 10);
  const made = await karim.post('/circulars', {
    versionId: form.versionId,
    departmentId,
    answers: {
      title,
      is_tech_role: tech,
      work_mode: 'ON_SITE',
      employment_type: 'FULL_TIME',
      vacancies: 2,
      deadline,
      qualifications: 'BSc in a related field',
      responsibilities: 'Build and maintain the product',
    },
  });
  if (made.status !== 201)
    throw new Error(`create circular → ${made.status} ${JSON.stringify(made.body)}`);
  const id = made.data.id;
  expect((await karim.post(`/circulars/${id}/submit`, {})).status).toBe(200);
  const pending = (await hr.get(`/circulars/${id}`)).data;
  const approved = await hr.post(`/circulars/${id}/approve`, { version: pending.version });
  expect(approved.status).toBe(200);
  const assign = async (userId, role) =>
    expect((await hr.post(`/circulars/${id}/assignments`, { userId, role })).status).toBe(201);
  for (const u of sorters) await assign(u, 'CV_SORTER');
  for (const u of interviewers) await assign(u, 'INTERVIEWER');
  for (const u of reviewers) await assign(u, 'TECH_REVIEWER');
  const detail = (await hr.get(`/circulars/${id}`)).data;
  return { id, slug: detail.slug, title };
}

// ---- shared flows for the scenarios ------------------------------------------------------------------------------

export const MONDAY = '2026-12-07T04:00:00Z'; // 10:00 in Dhaka
/** Calendar day `n` days after Monday 7 Dec 2026 as YYYY-MM-DD. */
export const day = (n) => new Date(Date.UTC(2026, 11, 7 + n)).toISOString().slice(0, 10);
/** An instant given as Dhaka wall-clock time on day `n`. */
export const at = (n, hhmm) => `${day(n)}T${hhmm}:00+06:00`;

/** Fresh demo data, Monday 10:00, empty mailbox, and a way to sign in as any demo person. */
export async function setup() {
  const { users, departments } = await ctl.seed();
  await ctl.setClock(MONDAY);
  await ctl.resetMail();
  const as = (key) => Actor.login(users[key].email);
  return { users, departments, as };
}

/** A candidate submits the public form through the API (the same calls the page makes). */
export async function applyViaApi(slug, person, extra = {}) {
  await ctl.resetLimits();
  const form = await (await fetch(`${BASE}/api/v1/public/jobs/${slug}/application-form`)).json();
  const { versionId, uploadToken } = form.data;
  const body = new FormData();
  body.append(
    'file',
    new Blob(['%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF'], { type: 'application/pdf' }),
    'cv.pdf',
  );
  const up = await fetch(`${BASE}/api/v1/public/files`, {
    method: 'POST',
    headers: { 'X-Upload-Token': uploadToken, ...X },
    body,
  });
  if (!up.ok) throw new Error(`upload → ${up.status} ${await up.text()}`);
  const file = (await up.json()).data;
  const res = await fetch(`${BASE}/api/v1/public/jobs/${slug}/applications`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Upload-Token': uploadToken, ...X },
    body: JSON.stringify({
      versionId,
      answers: {
        full_name: person.name,
        email: person.email,
        phone: person.phone ?? '+8801711000000',
        father_name: 'Father',
        address: 'House 1, Road 1, Dhaka',
        nid: person.nid ?? '1990123456789',
        expected_salary: '50000',
        education_degree: 'BSc',
        education_institute: 'BUET',
        education_year: 2019,
        experience_years: 3,
        can_join_immediately: 'yes',
        cv: [file.fileId],
        consent_whatsapp: true,
        ...extra,
      },
    }),
  });
  if (res.status !== 201) throw new Error(`apply → ${res.status} ${await res.text()}`);
  return res.json();
}

/** Applications of a circular as HR sees them, keyed by candidate email. */
export async function applicationsOf(hr, circularId) {
  const rows = (await hr.get(`/applications?circularId=${circularId}&pageSize=50`)).data;
  return Object.fromEntries(rows.map((r) => [r.candidate.email, r]));
}

/** The sorter marks, submits; the CEO approves. Returns the shortlist id. */
export async function shortlistAndApprove(
  { nusrat, approver },
  circularId,
  { shortlist = [], reject = [] },
) {
  for (const a of shortlist)
    expect(
      (await nusrat.put(`/circulars/${circularId}/sorting/${a.id}`, { decision: 'SHORTLIST' }))
        .status,
    ).toBe(200);
  for (const a of reject)
    expect(
      (
        await nusrat.put(`/circulars/${circularId}/sorting/${a.id}`, {
          decision: 'NOT_SHORTLIST',
          note: 'Not a fit for this role',
        })
      ).status,
    ).toBe(200);
  expect((await nusrat.post(`/circulars/${circularId}/shortlists/submit`, {})).status).toBe(200);
  const batch = (await approver.get(`/circulars/${circularId}/shortlists`)).data.find(
    (b) => b.status === 'SUBMITTED',
  );
  const res = await approver.post(
    `/shortlists/${batch.id}/approve`,
    {},
    { 'Idempotency-Key': `e2e-${batch.id}` },
  );
  expect(res.status).toBe(200);
  return batch.id;
}

/** Books the earliest free time through the link in the candidate's invitation email. Returns the booking token. */
export async function bookFromEmail(email, subject, pick = 0) {
  const msg = await mailTo(email, subject);
  const token = /\/book\/([^/"'\s<?]+)/.exec(msg.html + msg.text)[1];
  const page = (await (await fetch(`${BASE}/api/v1/public/book/${token}`)).json()).data;
  const res = await fetch(`${BASE}/api/v1/public/book/${token}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'X-Requested-With': 'saf-web' },
    body: JSON.stringify({ slotId: page.slots[pick].id }),
  });
  if (res.status !== 201) throw new Error(`book → ${res.status} ${await res.text()}`);
  return token;
}

/** One panel member's feedback through the API, using the published form. */
export async function giveFeedback(actor, interviewId, verdict) {
  const form = (await actor.get(`/interviews/${interviewId}/feedback/form`)).data;
  const fields = form.snapshot.fields;
  const answers = {};
  for (const f of fields) {
    if (f.type === 'RATING') answers[f.key] = 4;
    if (f.systemKey === 'feedback.verdict') answers[f.key] = verdict;
    if (f.systemKey === 'feedback.reasoning') answers[f.key] = `A considered view: ${verdict}.`;
  }
  const res = await actor.post(`/interviews/${interviewId}/feedback`, {
    versionId: form.versionId,
    answers,
  });
  expect(res.status).toBe(201);
  return res.data;
}

/** Hour of day (0–23) in Dhaka. */
export const dhakaHour = (d) => (new Date(d).getUTCHours() + 6) % 24;
export const inQuiet = (d) => dhakaHour(d) >= 21 || dhakaHour(d) < 9;

/** Moves the fake clock to a Dhaka wall-clock time and runs everything due. */
export async function travel(iso) {
  await ctl.setClock(iso);
  await ctl.drain();
}

/** Plain text of the candidate's status page. */
export async function statusText(page, email, subject) {
  const mail = await mailTo(email, subject);
  await page.goto(pathOf(linkIn(mail, '/status/')));
  await page.waitForLoadState('networkidle');
  return page.locator('main').innerText();
}
