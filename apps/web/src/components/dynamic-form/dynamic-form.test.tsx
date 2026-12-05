import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/lib/api';
import { DynamicForm, groupSteps, MAX_STEPS } from './DynamicForm';
import { ReadOnlySubmission } from './ReadOnlySubmission';
import type { FormSnapshot, SnapshotField } from './types';

const f = (
  key: string,
  type: SnapshotField['type'],
  over: Partial<SnapshotField> = {},
): SnapshotField => ({
  key,
  label: key,
  type,
  required: false,
  config: {},
  isSensitive: false,
  systemKey: null,
  ...over,
});

const snapshot: FormSnapshot = {
  fields: [
    f('full_name', 'TEXT', { label: 'Full name', required: true }),
    f('email', 'EMAIL', { label: 'Email', required: true }),
    f('experience_years', 'NUMBER', {
      label: 'Years of experience',
      required: true,
      config: { min: 0, max: 50 },
    }),
    f('can_join', 'RADIO', {
      label: 'Can you join immediately?',
      required: true,
      config: {
        options: [
          { value: 'yes', label: 'Yes' },
          { value: 'no', label: 'No' },
        ],
      },
    }),
    f('notice_days', 'NUMBER', {
      label: 'Notice period (days)',
      required: true,
      config: { showIf: { field: 'can_join', equals: 'no' } },
    }),
    f('consent', 'CHECKBOX', {
      label: 'Consent',
      required: true,
      config: { mustBeTrue: true, help: 'I agree to receive updates on WhatsApp' },
    }),
  ],
};

describe('DynamicForm', () => {
  it('shows field errors from the shared compiler and does not submit', async () => {
    const onSubmit = vi.fn();
    render(<DynamicForm snapshot={snapshot} onSubmit={onSubmit} />);
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect((await screen.findAllByText('Required')).length).toBeGreaterThanOrEqual(3);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('showIf fields appear only when the condition holds; hidden answers are not submitted', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<DynamicForm snapshot={snapshot} onSubmit={onSubmit} />);
    expect(screen.queryByLabelText('Notice period (days)')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Full name'), 'Rafi Ahmed');
    await user.type(screen.getByLabelText('Email'), ' Rafi@Example.com ');
    await user.type(screen.getByLabelText('Years of experience'), '4');
    await user.click(screen.getByRole('radio', { name: 'No' }));
    await user.type(await screen.findByLabelText('Notice period (days)'), '30');
    await user.click(screen.getByRole('radio', { name: 'Yes' }));
    expect(screen.queryByLabelText('Notice period (days)')).not.toBeInTheDocument();
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).toEqual({
      full_name: 'Rafi Ahmed',
      email: 'rafi@example.com',
      experience_years: 4,
      can_join: 'yes',
      consent: true,
    });
  });

  it('maps server validation details back onto the fields', async () => {
    const onSubmit = vi.fn().mockRejectedValue(
      new ApiError(400, {
        code: 'VALIDATION_FAILED',
        message: 'Some answers are invalid',
        details: [{ path: 'answers.email', message: 'You already applied with this email' }],
      }),
    );
    const user = userEvent.setup();
    render(
      <DynamicForm
        snapshot={{ fields: [f('email', 'EMAIL', { label: 'Email', required: true })] }}
        onSubmit={onSubmit}
      />,
    );
    await user.type(screen.getByLabelText('Email'), 'a@example.com');
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(await screen.findByText('You already applied with this email')).toBeInTheDocument();
  });

  it('marks optional fields and uploads a file through the given uploader', async () => {
    const upload = vi
      .fn()
      .mockResolvedValue({ id: '0190a000-0000-7000-8000-000000000001', name: 'cv.pdf' });
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(
      <DynamicForm
        snapshot={{
          fields: [
            f('cv', 'FILE', {
              label: 'CV',
              required: true,
              config: { accept: ['application/pdf'] },
            }),
            f('note', 'TEXT', { label: 'Note' }),
          ],
        }}
        upload={upload}
        onSubmit={onSubmit}
      />,
    );
    expect(screen.getByText('Note (optional)')).toBeInTheDocument();
    await user.upload(
      screen.getByLabelText('CV'),
      new File(['%PDF-1.4'], 'cv.pdf', { type: 'application/pdf' }),
    );
    expect(await screen.findByText('cv.pdf')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).toEqual({ cv: ['0190a000-0000-7000-8000-000000000001'] });
  });
});

describe('steps never exceed four', () => {
  const sec = (n: number) => ({ key: `s${n}`, title: `Section ${n}`, nodes: [], keys: [`k${n}`] });
  const sizes = (n: number) =>
    groupSteps(Array.from({ length: n }, (_, i) => sec(i + 1))).map((s) => s.parts.length);

  it('keeps every section, shared as evenly as possible', () => {
    expect(MAX_STEPS).toBe(4);
    expect(sizes(1)).toEqual([1]);
    expect(sizes(3)).toEqual([1, 1, 1]);
    expect(sizes(4)).toEqual([1, 1, 1, 1]);
    expect(sizes(6)).toEqual([2, 2, 1, 1]);
    expect(sizes(9)).toEqual([3, 2, 2, 2]);
    const six = groupSteps(Array.from({ length: 6 }, (_, i) => sec(i + 1)));
    expect(six.map((s) => s.title)).toEqual([
      'Section 1 & Section 2',
      'Section 3 & Section 4',
      'Section 5',
      'Section 6',
    ]);
    expect(six.flatMap((s) => s.keys)).toEqual(['k1', 'k2', 'k3', 'k4', 'k5', 'k6']);
  });

  it('a form with six sections opens as four steps, each section keeping its heading', async () => {
    const six: FormSnapshot = {
      fields: Array.from({ length: 6 }, (_, i) => [
        f(`sec${i}`, 'SECTION', { label: `Part ${i + 1}` }),
        f(`field${i}`, 'TEXT', { label: `Field ${i + 1}` }),
      ]).flat(),
    };
    const user = userEvent.setup();
    render(<DynamicForm snapshot={six} onSubmit={vi.fn()} cards steps submitLabel="Send" />);
    expect(
      screen.getByRole('navigation', { name: 'Progress' }).querySelectorAll('li'),
    ).toHaveLength(4);
    // the first step carries two sections
    expect(screen.getByRole('heading', { name: 'Part 1' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Part 2' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Part 3' })).not.toBeInTheDocument();
    for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('heading', { name: 'Part 6' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument();
  });
});

describe('DynamicForm formatted text', () => {
  const rich: FormSnapshot = {
    fields: [
      f('qualifications', 'RICH_TEXT', { label: 'Required qualifications', required: true }),
    ],
  };

  it('has bold, bullets and links, and refuses an empty box', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<DynamicForm snapshot={rich} onSubmit={onSubmit} submitLabel="Save" />);
    for (const name of ['Bold', 'Italic', 'Bullets', 'Numbers', 'Link'])
      expect(screen.getByRole('button', { name })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Required')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('sends the formatted HTML it was given', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    const html =
      '<ul><li><p>BSc degree</p></li><li><p>2 years of <strong>experience</strong></p></li></ul>';
    render(
      <DynamicForm
        snapshot={rich}
        defaultValues={{ qualifications: html }}
        onSubmit={onSubmit}
        submitLabel="Save"
      />,
    );
    expect(screen.getByRole('textbox', { name: /Required qualifications/ })).toHaveTextContent(
      'BSc degree',
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0].qualifications).toBe(html);
  });

  it('opens an older plain-text answer as a bullet list', () => {
    render(
      <DynamicForm
        snapshot={rich}
        defaultValues={{ qualifications: 'First item\nSecond item' }}
        onSubmit={vi.fn()}
      />,
    );
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'First item',
      'Second item',
    ]);
  });

  it('read-only view shows the formatting, not the tags', () => {
    render(
      <ReadOnlySubmission
        items={[
          {
            key: 'benefits',
            label: 'Benefits',
            type: 'RICH_TEXT',
            sensitive: false,
            value: '<p>Free <strong>lunch</strong></p>',
          },
        ]}
      />,
    );
    expect(screen.getByText('lunch').tagName).toBe('STRONG');
    expect(screen.queryByText(/<strong>/)).not.toBeInTheDocument();
  });
});

describe('web addresses in answers', () => {
  const item = (value: string) => ({
    key: 'portfolio_url',
    label: 'Portfolio or LinkedIn',
    type: 'URL',
    sensitive: false,
    value,
  });

  it('get an Open button that loads the page in a new tab', () => {
    render(<ReadOnlySubmission items={[item('https://www.example.com/me')]} />);
    const open = screen.getByRole('link', {
      name: /Open https:\/\/www.example.com\/me in a new tab/,
    });
    expect(open).toHaveAttribute('href', 'https://www.example.com/me');
    expect(open).toHaveAttribute('target', '_blank');
    expect(open).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('only web addresses become links; anything else stays plain text', () => {
    render(<ReadOnlySubmission items={[item('javascript:alert(1)')]} />);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText('javascript:alert(1)')).toBeInTheDocument();
  });
});

describe('ReadOnlySubmission', () => {
  it('shows labels and readable values, masks sensitive ones', () => {
    render(
      <ReadOnlySubmission
        items={[
          {
            key: 'full_name',
            label: 'Full name',
            type: 'TEXT',
            sensitive: false,
            value: 'Rafi Ahmed',
          },
          {
            key: 'can_join',
            label: 'Can join now',
            type: 'CHECKBOX',
            sensitive: false,
            value: true,
          },
          {
            key: 'dob',
            label: 'Date of birth',
            type: 'DATE',
            sensitive: false,
            value: '1995-03-17',
          },
          { key: 'nid', label: 'NID number', type: 'TEXT', sensitive: true, value: '••••6789' },
        ]}
      />,
    );
    expect(screen.getByText('Rafi Ahmed')).toBeInTheDocument();
    expect(screen.getByText('Yes')).toBeInTheDocument();
    expect(screen.getByText('17 Mar 1995')).toBeInTheDocument();
    expect(screen.getByText('••••6789')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reveal' })).not.toBeInTheDocument();
  });
});
