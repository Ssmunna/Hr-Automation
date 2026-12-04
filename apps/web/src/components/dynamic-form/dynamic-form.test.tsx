import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/lib/api';
import { DynamicForm } from './DynamicForm';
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
    const onSubmit = vi
      .fn()
      .mockRejectedValue(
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
