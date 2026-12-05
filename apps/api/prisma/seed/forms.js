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
// .doc files are detected as an OLE container (application/x-cfb), so both names are listed.
const CV_TYPES = [
  'application/pdf',
  'application/msword',
  'application/x-cfb',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];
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
      f('sec_personal', 'Personal information', 'SECTION'),
      f('full_name', 'Full name', 'TEXT', {
        required: true,
        systemKey: 'candidate.full_name',
        config: { maxLength: 160 },
      }),
      f('email', 'Email', 'EMAIL', { required: true, systemKey: 'candidate.email' }),
      f('phone', 'Phone', 'PHONE', {
        required: true,
        systemKey: 'candidate.phone',
        config: { defaultCountry: 'BD', placeholder: '+8801XXXXXXXXX' },
      }),
      f('father_name', "Father's name", 'TEXT', {
        required: true,
        systemKey: 'candidate.father_name',
        config: { maxLength: 160 },
      }),
      f('address', 'Present address', 'TEXTAREA', {
        required: true,
        systemKey: 'candidate.address',
        config: { maxLength: 500 },
      }),
      f('nid', 'National ID number', 'TEXT', {
        required: true,
        isSensitive: true,
        systemKey: 'candidate.nid',
        config: {
          pattern: '^(\\d{10}|\\d{13}|\\d{17})$',
          patternMessage: 'Enter 10, 13 or 17 digits',
        },
      }),
      f('sec_background', 'Education & experience', 'SECTION'),
      f('education_degree', 'Highest degree or exam', 'TEXT', {
        required: true,
        config: { maxLength: 200, placeholder: 'e.g. BSc in Computer Science' },
      }),
      f('education_institute', 'Institute', 'TEXT', {
        required: true,
        config: { maxLength: 200, placeholder: 'e.g. BUET' },
      }),
      f('education_year', 'Passing year', 'NUMBER', {
        required: true,
        config: { min: 1970, max: 2100, integer: true, placeholder: 'e.g. 2022' },
      }),
      f('education_result', 'Result or CGPA', 'TEXT', {
        config: { maxLength: 60, placeholder: 'e.g. 3.75 out of 4.00' },
      }),
      f('experience', 'Work experience', 'TEXTAREA', { config: { maxLength: 3000 } }),
      f('experience_years', 'Years of experience', 'NUMBER', {
        required: true,
        config: { min: 0, max: 50 },
      }),
      f('sec_availability', 'Salary & availability', 'SECTION'),
      f('expected_salary', 'Expected salary (BDT per month)', 'CURRENCY', {
        required: true,
        systemKey: 'application.expected_salary',
        config: { min: 0 },
      }),
      f('can_join_immediately', 'Can you join within 30 days?', 'RADIO', {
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
      f('sec_cv', 'CV & updates', 'SECTION'),
      f('cv', 'CV (PDF, DOC or DOCX, up to 20 MB)', 'FILE', {
        required: true,
        systemKey: 'application.cv',
        config: { accept: CV_TYPES, maxSizeMb: 20, maxFiles: 1 },
      }),
      f('portfolio_url', 'Portfolio or LinkedIn', 'URL'),
      f('consent_whatsapp', 'Send me updates on WhatsApp', 'CHECKBOX', {
        required: true,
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
        systemKey: 'feedback.verdict',
        config: {
          options: [
            { value: 'like', label: 'Like' },
            { value: 'dislike', label: "Don't like" },
          ],
        },
      }),
      f('technical_depth', 'Technical depth', 'RATING', { required: true, config: { scale: 5 } }),
      f('communication', 'Communication', 'RATING', { required: true, config: { scale: 5 } }),
      f('problem_solving', 'Problem solving', 'RATING', { required: true, config: { scale: 5 } }),
      f('culture_fit', 'Culture fit', 'RATING', { required: true, config: { scale: 5 } }),
      f('comments', 'Why?', 'TEXTAREA', {
        required: true,
        systemKey: 'feedback.reasoning',
        config: { minLength: 10, maxLength: 2000 },
      }),
    ],
  },
  {
    key: 'tech_review.default',
    name: 'Technical review',
    purpose: 'TECH_REVIEW',
    fields: [
      f('verdict', 'Verdict', 'RADIO', {
        required: true,
        systemKey: 'feedback.verdict',
        config: {
          options: [
            { value: 'like', label: 'Like' },
            { value: 'dislike', label: "Don't like" },
          ],
        },
      }),
      f('technical_skill', 'Technical skill', 'RATING', { required: true, config: { scale: 5 } }),
      f('problem_solving', 'Problem solving', 'RATING', { required: true, config: { scale: 5 } }),
      f('comments', 'Why?', 'TEXTAREA', {
        required: true,
        systemKey: 'feedback.reasoning',
        config: { minLength: 10, maxLength: 2000 },
      }),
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

// The circular form (H-02). Department, office location and application form are chosen outside the form (their options
// come from the database); everything else is here, and HR can add fields in the form editor.
const WORK_MODES = [
  { value: 'ON_SITE', label: 'On-site' },
  { value: 'REMOTE', label: 'Remote' },
  { value: 'HYBRID', label: 'Hybrid' },
];
const EMPLOYMENT_TYPES = [
  { value: 'FULL_TIME', label: 'Full-time' },
  { value: 'PART_TIME', label: 'Part-time' },
  { value: 'CONTRACTUAL', label: 'Contractual' },
  { value: 'INTERNSHIP', label: 'Internship' },
];
FORMS.push({
  key: 'circular.default',
  name: 'Circular',
  purpose: 'CIRCULAR',
  fields: [
    f('title', 'Position title', 'TEXT', {
      required: true,
      systemKey: 'circular.title',
      config: { maxLength: 160 },
    }),
    f('designation', 'Designation key', 'TEXT', {
      config: {
        pattern: '^[a-z][a-z0-9_]{1,79}$',
        patternMessage: 'Lower-case letters, digits and underscores',
        help: 'Picks the appointment letter later, e.g. backend_engineer',
      },
    }),
    f('is_tech_role', 'Tech role: needs tech review', 'CHECKBOX'),
    f('work_mode', 'Work mode', 'RADIO', {
      required: true,
      systemKey: 'circular.work_mode',
      config: { options: WORK_MODES },
    }),
    f('employment_type', 'Employment type', 'RADIO', {
      required: true,
      systemKey: 'circular.employment_type',
      config: { options: EMPLOYMENT_TYPES },
    }),
    f('vacancies', 'Vacancies', 'NUMBER', {
      required: true,
      systemKey: 'circular.vacancies',
      config: { min: 1, max: 500, integer: true },
    }),
    f('salary_min', 'Salary from (BDT)', 'CURRENCY', { config: { min: 0 } }),
    f('salary_max', 'Salary to (BDT)', 'CURRENCY', { config: { min: 0 } }),
    f('show_salary', 'Show the salary range on the job page', 'CHECKBOX'),
    f('deadline', 'Apply by', 'DATE', {
      required: true,
      systemKey: 'circular.deadline',
      config: { min: 'today+1d' },
    }),
    f('qualifications', 'Required qualifications', 'RICH_TEXT', {
      required: true,
      config: {
        help: 'Use the list button for bullets. You can bold, italicise and add links.',
        maxLength: 4000,
      },
    }),
    f('responsibilities', 'Job responsibilities', 'RICH_TEXT', {
      required: true,
      config: {
        help: 'Use the list button for bullets. You can bold, italicise and add links.',
        maxLength: 4000,
      },
    }),
    f('benefits', 'Benefits', 'RICH_TEXT', { config: { maxLength: 2000 } }),
    f('experience_years', 'Years of experience', 'NUMBER', { config: { min: 0, max: 50 } }),
    f('about_team', 'About the team', 'RICH_TEXT', { config: { maxLength: 2000 } }),
  ],
});
