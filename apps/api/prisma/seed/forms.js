// Default forms, version 1, published. System fields (systemKey) map to real columns and cannot be removed.
const f = (key, label, type, o = {}) => ({
  key,
  label,
  type,
  required: false,
  config: {},
  isSensitive: false,
  systemKey: null,
  ...o,
});
const yesNo = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
];

export const FORMS = [
  {
    key: 'application.default',
    name: 'Application form',
    purpose: 'APPLICATION',
    fields: [
      f('full_name', 'Full name', 'TEXT', {
        required: true,
        systemKey: 'candidate.full_name',
        config: { maxLength: 120 },
      }),
      f('email', 'Email', 'EMAIL', { required: true, systemKey: 'candidate.email' }),
      f('phone', 'Phone', 'PHONE', {
        required: true,
        systemKey: 'candidate.phone',
        config: { defaultCountry: 'BD' },
      }),
      f('current_company', 'Current company', 'TEXT', { config: { maxLength: 120 } }),
      f('experience_years', 'Years of experience', 'NUMBER', {
        required: true,
        config: { min: 0, max: 50 },
      }),
      f('expected_salary', 'Expected salary (BDT)', 'CURRENCY', {
        required: true,
        config: { min: 0 },
      }),
      f('can_join_immediately', 'Can you join immediately?', 'RADIO', {
        required: true,
        config: { options: yesNo },
      }),
      f('notice_period_days', 'Notice period (days)', 'NUMBER', {
        config: {
          min: 0,
          max: 180,
          integer: true,
          showIf: { field: 'can_join_immediately', equals: 'no' },
        },
      }),
      f('cv', 'CV (PDF)', 'FILE', {
        required: true,
        systemKey: 'candidate.cv',
        config: { accept: ['application/pdf'], maxSizeMb: 10, maxFiles: 1 },
      }),
      f('portfolio_url', 'Portfolio or LinkedIn', 'URL'),
      f('consent_whatsapp', 'I agree to receive updates on WhatsApp', 'CHECKBOX', {
        systemKey: 'candidate.whatsapp_consent',
      }),
    ],
  },
  {
    key: 'interview_feedback.default',
    name: 'Interview feedback',
    purpose: 'INTERVIEW_FEEDBACK',
    fields: [
      f('verdict', 'Verdict', 'RADIO', {
        required: true,
        config: {
          options: [
            { value: 'like', label: 'Like' },
            { value: 'dislike', label: 'Dislike' },
          ],
        },
      }),
      f('communication', 'Communication', 'RATING', { required: true, config: { scale: 5 } }),
      f('culture_fit', 'Culture fit', 'RATING', { required: true, config: { scale: 5 } }),
      f('comments', 'Comments', 'TEXTAREA', { required: true, config: { maxLength: 2000 } }),
    ],
  },
  {
    key: 'tech_review.default',
    name: 'Technical review',
    purpose: 'TECH_REVIEW',
    fields: [
      f('verdict', 'Verdict', 'RADIO', {
        required: true,
        config: {
          options: [
            { value: 'like', label: 'Like' },
            { value: 'dislike', label: 'Dislike' },
          ],
        },
      }),
      f('technical_skill', 'Technical skill', 'RATING', { required: true, config: { scale: 5 } }),
      f('problem_solving', 'Problem solving', 'RATING', { required: true, config: { scale: 5 } }),
      f('comments', 'Comments', 'TEXTAREA', { required: true, config: { maxLength: 2000 } }),
    ],
  },
  {
    key: 'enrollment.default',
    name: 'Employee enrollment',
    purpose: 'ENROLLMENT',
    fields: [
      f('full_name', 'Full name', 'TEXT', { required: true, config: { maxLength: 120 } }),
      f('photo', 'Photo', 'IMAGE', {
        required: true,
        config: { accept: ['image/jpeg', 'image/png'], maxSizeMb: 5, maxFiles: 1 },
      }),
      f('date_of_birth', 'Date of birth', 'DATE', { required: true, config: { max: 'today' } }),
      f('blood_group', 'Blood group', 'SELECT', {
        required: true,
        config: {
          options: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((v) => ({
            value: v,
            label: v,
          })),
        },
      }),
      f('emergency_phone', 'Emergency contact phone', 'PHONE', { required: true }),
      f('nid_number', 'NID number', 'TEXT', { required: true, isSensitive: true }),
      f('bank_name', 'Bank name', 'TEXT', { required: true, config: { maxLength: 120 } }),
      f('bank_account_number', 'Bank account number', 'TEXT', {
        required: true,
        isSensitive: true,
      }),
    ],
  },
];
