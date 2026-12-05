import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderApp } from '@/test/utils';

afterEach(() => vi.unstubAllGlobals());

const company = {
  name: 'Second Source',
  area: 'Dhanmondi, Dhaka',
  address: 'Second Source, House 12, Road 5, Dhanmondi, Dhaka 1205',
  email: 'jobs@secondsource.com.bd',
};
const card = (over = {}) => ({
  slug: 'backend-engineer-cir-2026-014',
  title: 'Backend Engineer (Node.js)',
  department: { id: 1, name: 'Engineering' },
  workMode: 'ON_SITE',
  employmentType: 'FULL_TIME',
  deadline: '2026-12-20',
  ...over,
});
const open = (over = {}) => ({
  ...card(),
  company,
  isOpen: true,
  vacancies: 2,
  officeName: null,
  salary: null,
  experienceYears: 2,
  aboutTeam: null,
  benefits: '',
  qualifications:
    '<ul><li>BSc in Computer Science or similar</li><li><strong>2+ years</strong> building REST APIs</li></ul>',
  responsibilities: '<ul><li>Build and maintain backend services</li></ul>',
  ...over,
});
const base = { 'GET /public/company': { body: { data: company } } };

describe('public job list', () => {
  it('shows open positions as cards with chips, apply-by date and a View link; footer has the address', async () => {
    mockApi({
      ...base,
      'GET /public/jobs': {
        body: {
          data: {
            company,
            jobs: [
              card(),
              card({
                slug: 'content-writer-cir-2026-015',
                title: 'Content Writer (Bangla)',
                department: { id: 2, name: 'Marketing' },
                workMode: 'REMOTE',
                employmentType: 'PART_TIME',
                deadline: '2026-12-15',
              }),
            ],
          },
        },
      },
    });
    renderApp('/jobs');
    expect(await screen.findByRole('heading', { name: 'Open positions' })).toBeInTheDocument();
    expect(
      await screen.findByText('Join the team at Second Source in Dhanmondi, Dhaka.'),
    ).toBeInTheDocument();
    const first = (await screen.findByText('Backend Engineer (Node.js)')).closest(
      'article',
    ) as HTMLElement;
    expect(within(first).getByText('On-site')).toBeInTheDocument();
    expect(within(first).getByText('Full-time')).toBeInTheDocument();
    expect(within(first).getByText('Apply by 20 Dec 2026')).toBeInTheDocument();
    expect(
      within(first).getByRole('link', { name: 'View Backend Engineer (Node.js)' }),
    ).toHaveAttribute('href', '/jobs/backend-engineer-cir-2026-014');
    expect(
      await screen.findByText(/House 12, Road 5.*jobs@secondsource.com.bd/),
    ).toBeInTheDocument();
  });

  it('searching sends the words to the API; an empty result says so', async () => {
    const calls = mockApi({
      ...base,
      'GET /public/jobs': (r) => ({
        body: { data: { company, jobs: r.path.includes('q=zzz') ? [] : [card()] } },
      }),
    });
    const user = userEvent.setup();
    renderApp('/jobs');
    await screen.findByText('Backend Engineer (Node.js)');
    await user.type(screen.getByLabelText('Search by position or department'), 'zzz');
    expect(await screen.findByText('No positions match your search')).toBeInTheDocument();
    expect(calls.some((c) => c.path.includes('q=zzz'))).toBe(true);
  });

  it('with nothing published it says there are no open positions', async () => {
    mockApi({ ...base, 'GET /public/jobs': { body: { data: { company, jobs: [] } } } });
    renderApp('/jobs');
    expect(await screen.findByText('No open positions right now')).toBeInTheDocument();
  });

  it('needs no sign-in: no /auth/me call is made', async () => {
    const calls = mockApi({
      ...base,
      'GET /public/jobs': { body: { data: { company, jobs: [] } } },
    });
    renderApp('/jobs');
    await screen.findByText('No open positions right now');
    expect(calls.some((c) => c.path.startsWith('/auth'))).toBe(false);
  });
});

describe('public job page', () => {
  it('shows qualifications and responsibilities as bullets, key facts and Apply now', async () => {
    mockApi({
      ...base,
      'GET /public/jobs/backend-engineer-cir-2026-014': {
        body: { data: open({ salary: { min: '60000', max: '90000' } }) },
      },
    });
    renderApp('/jobs/backend-engineer-cir-2026-014');
    expect(
      await screen.findByRole('heading', { name: 'Backend Engineer (Node.js)' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Engineering · Second Source, Dhanmondi, Dhaka')).toBeInTheDocument();
    const quals = screen
      .getByRole('heading', { name: 'Required qualifications' })
      .closest('section') as HTMLElement;
    expect(
      within(quals)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['BSc in Computer Science or similar', '2+ years building REST APIs']);
    const facts = screen
      .getByRole('heading', { name: 'Key facts' })
      .closest('aside') as HTMLElement;
    expect(within(facts).getByText('On-site')).toBeInTheDocument();
    expect(within(facts).getByText('Full-time')).toBeInTheDocument();
    expect(within(facts).getByText('20 Dec 2026')).toBeInTheDocument();
    expect(within(facts).getByText('৳ 60,000 to ৳ 90,000')).toBeInTheDocument();
    for (const link of screen.getAllByRole('link', { name: 'Apply now' }))
      expect(link).toHaveAttribute('href', '/apply/backend-engineer-cir-2026-014');
    expect(document.title).toBe('Backend Engineer (Node.js) · Second Source');
  });

  it('hides the salary row when the API sends none', async () => {
    mockApi({
      ...base,
      'GET /public/jobs/backend-engineer-cir-2026-014': { body: { data: open() } },
    });
    renderApp('/jobs/backend-engineer-cir-2026-014');
    await screen.findByRole('heading', { name: 'Key facts' });
    expect(screen.queryByText('Salary')).not.toBeInTheDocument();
  });

  it('CI-11: a closed position shows "This position is closed", a link to all jobs, and no Apply button', async () => {
    mockApi({
      ...base,
      'GET /public/jobs/backend-engineer-cir-2026-014': {
        body: {
          data: {
            slug: 'x',
            title: 'Backend Engineer (Node.js)',
            department: { id: 1, name: 'Engineering' },
            company,
            isOpen: false,
          },
        },
      },
    });
    renderApp('/jobs/backend-engineer-cir-2026-014');
    expect(await screen.findByText('This position is closed')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Apply now' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See all open positions' })).toHaveAttribute(
      'href',
      '/jobs',
    );
  });

  it('an unknown slug shows a friendly not-found card', async () => {
    mockApi({
      ...base,
      'GET /public/jobs/old-link': {
        status: 404,
        body: { error: { code: 'NOT_FOUND', message: 'Job not found' } },
      },
    });
    renderApp('/jobs/old-link');
    expect(await screen.findByText('We couldn’t find this position')).toBeInTheDocument();
  });
});
