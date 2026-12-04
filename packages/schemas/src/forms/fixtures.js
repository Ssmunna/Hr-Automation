// Shared by the schemas, API and web tests (FB-10): the same cases must give the same result everywhere.
// `valid` is the expected pass/fail; `output` the expected cleaned answers; `errors` the paths that must fail.
const field = (key, type, o = {}) => ({
  key,
  label: key,
  type,
  required: false,
  config: {},
  isSensitive: false,
  systemKey: null,
  ...o,
});
const one = (f, today) => ({ today, fields: [f] });
const U1 = '0190a000-0000-7000-8000-000000000001';
const OPTS = [
  { value: 'a', label: 'A' },
  { value: 'b', label: 'B' },
];
const TODAY = '2026-12-07';

export const FIXTURE_TODAY = TODAY;

export const formFixtures = [
  // TEXT / TEXTAREA
  {
    name: 'text ok, trimmed',
    snapshot: one(field('v', 'TEXT', { config: { minLength: 2, maxLength: 5 } })),
    answers: { v: '  abc ' },
    valid: true,
    output: { v: 'abc' },
  },
  {
    name: 'text too short',
    snapshot: one(field('v', 'TEXT', { config: { minLength: 3 } })),
    answers: { v: 'ab' },
    valid: false,
    errors: ['v'],
  },
  {
    name: 'text pattern message',
    snapshot: one(
      field('v', 'TEXT', { config: { pattern: '^[A-Z]{2}$', patternMessage: 'Two capitals' } }),
    ),
    answers: { v: 'abc' },
    valid: false,
    errors: ['v'],
  },
  {
    name: 'textarea too long',
    snapshot: one(field('v', 'TEXTAREA', { config: { maxLength: 3 } })),
    answers: { v: 'abcd' },
    valid: false,
    errors: ['v'],
  },
  // EMAIL / PHONE
  {
    name: 'email lower-cased',
    snapshot: one(field('v', 'EMAIL')),
    answers: { v: ' Rafi@Example.COM ' },
    valid: true,
    output: { v: 'rafi@example.com' },
  },
  {
    name: 'email invalid',
    snapshot: one(field('v', 'EMAIL')),
    answers: { v: 'rafi@' },
    valid: false,
    errors: ['v'],
  },
  {
    name: 'phone e164 ok, spaces removed',
    snapshot: one(field('v', 'PHONE')),
    answers: { v: '+880 1700-000000' },
    valid: true,
    output: { v: '+8801700000000' },
  },
  {
    name: 'phone local format rejected',
    snapshot: one(field('v', 'PHONE')),
    answers: { v: '01700000000' },
    valid: false,
    errors: ['v'],
  },
  // NUMBER / CURRENCY
  {
    name: 'number ok',
    snapshot: one(field('v', 'NUMBER', { config: { min: 0, max: 50, integer: true } })),
    answers: { v: 5 },
    valid: true,
    output: { v: 5 },
  },
  {
    name: 'number as text rejected',
    snapshot: one(field('v', 'NUMBER')),
    answers: { v: '5' },
    valid: false,
    errors: ['v'],
  },
  {
    name: 'number out of range',
    snapshot: one(field('v', 'NUMBER', { config: { max: 10 } })),
    answers: { v: 11 },
    valid: false,
    errors: ['v'],
  },
  {
    name: 'number must be whole',
    snapshot: one(field('v', 'NUMBER', { config: { integer: true } })),
    answers: { v: 1.5 },
    valid: false,
    errors: ['v'],
  },
  {
    name: 'currency ok',
    snapshot: one(field('v', 'CURRENCY', { config: { min: 1000 } })),
    answers: { v: '30000.50' },
    valid: true,
    output: { v: '30000.50' },
  },
  {
    name: 'currency too many decimals',
    snapshot: one(field('v', 'CURRENCY')),
    answers: { v: '10.123' },
    valid: false,
    errors: ['v'],
  },
  {
    name: 'currency below min',
    snapshot: one(field('v', 'CURRENCY', { config: { min: 1000 } })),
    answers: { v: '500' },
    valid: false,
    errors: ['v'],
  },
  // DATE
  {
    name: 'date ok',
    snapshot: one(field('v', 'DATE'), TODAY),
    answers: { v: '2026-12-31' },
    valid: true,
    output: { v: '2026-12-31' },
  },
  {
    name: 'date not real',
    snapshot: one(field('v', 'DATE'), TODAY),
    answers: { v: '2026-02-30' },
    valid: false,
    errors: ['v'],
  },
  {
    name: 'date max today: future rejected',
    snapshot: one(field('v', 'DATE', { config: { max: 'today' } }), TODAY),
    answers: { v: '2026-12-08' },
    valid: false,
    errors: ['v'],
  },
  {
    name: 'date max today: today ok',
    snapshot: one(field('v', 'DATE', { config: { max: 'today' } }), TODAY),
    answers: { v: TODAY },
    valid: true,
    output: { v: TODAY },
  },
  {
    name: 'date min today+30d',
    snapshot: one(field('v', 'DATE', { config: { min: 'today+30d' } }), TODAY),
    answers: { v: '2027-01-05' },
    valid: false,
    errors: ['v'],
  },
  // SELECT / RADIO / MULTISELECT
  {
    name: 'select ok',
    snapshot: one(field('v', 'SELECT', { config: { options: OPTS } })),
    answers: { v: 'a' },
    valid: true,
    output: { v: 'a' },
  },
  {
    name: 'select unknown option',
    snapshot: one(field('v', 'RADIO', { config: { options: OPTS } })),
    answers: { v: 'z' },
    valid: false,
    errors: ['v'],
  },
  {
    name: 'multiselect ok',
    snapshot: one(
      field('v', 'MULTISELECT', { config: { options: OPTS, minItems: 1, maxItems: 2 } }),
    ),
    answers: { v: ['a', 'b'] },
    valid: true,
    output: { v: ['a', 'b'] },
  },
  {
    name: 'multiselect too many',
    snapshot: one(field('v', 'MULTISELECT', { config: { options: OPTS, maxItems: 1 } })),
    answers: { v: ['a', 'b'] },
    valid: false,
    errors: ['v'],
  },
  // CHECKBOX / RATING
  {
    name: 'checkbox false is a value',
    snapshot: one(field('v', 'CHECKBOX', { required: true })),
    answers: { v: false },
    valid: true,
    output: { v: false },
  },
  {
    name: 'consent must be ticked',
    snapshot: one(field('v', 'CHECKBOX', { required: true, config: { mustBeTrue: true } })),
    answers: { v: false },
    valid: false,
    errors: ['v'],
  },
  {
    name: 'rating ok',
    snapshot: one(field('v', 'RATING', { config: { scale: 5 } })),
    answers: { v: 4 },
    valid: true,
    output: { v: 4 },
  },
  {
    name: 'rating out of scale',
    snapshot: one(field('v', 'RATING', { config: { scale: 5 } })),
    answers: { v: 6 },
    valid: false,
    errors: ['v'],
  },
  // FILE / IMAGE / URL
  {
    name: 'file ids ok',
    snapshot: one(field('v', 'FILE', { config: { maxFiles: 2 } })),
    answers: { v: [U1] },
    valid: true,
    output: { v: [U1] },
  },
  {
    name: 'file id not a uuid',
    snapshot: one(field('v', 'IMAGE')),
    answers: { v: ['x'] },
    valid: false,
    errors: ['v'],
  },
  {
    name: 'url ok',
    snapshot: one(field('v', 'URL')),
    answers: { v: 'https://github.com/rafi' },
    valid: true,
    output: { v: 'https://github.com/rafi' },
  },
  {
    name: 'url host allow-list',
    snapshot: one(field('v', 'URL', { config: { hosts: ['github.com'] } })),
    answers: { v: 'https://example.org/x' },
    valid: false,
    errors: ['v'],
  },
  // required / optional / empty
  {
    name: 'required missing',
    snapshot: one(field('v', 'TEXT', { required: true })),
    answers: {},
    valid: false,
    errors: ['v'],
  },
  {
    name: 'required empty string',
    snapshot: one(field('v', 'TEXT', { required: true })),
    answers: { v: '' },
    valid: false,
    errors: ['v'],
  },
  {
    name: 'optional empty is dropped',
    snapshot: one(field('v', 'TEXT')),
    answers: { v: '' },
    valid: true,
    output: {},
  },
  // FB-04 unknown key
  {
    name: 'FB-04 unknown key rejected',
    snapshot: one(field('v', 'TEXT')),
    answers: { v: 'x', extra: 'y' },
    valid: false,
    errors: ['extra'],
  },
  // FB-02 / FB-03 showIf
  {
    name: 'FB-02 hidden required field is not required and its value is dropped',
    snapshot: {
      today: TODAY,
      fields: [
        field('join', 'RADIO', {
          required: true,
          config: {
            options: [
              { value: 'yes', label: 'Y' },
              { value: 'no', label: 'N' },
            ],
          },
        }),
        field('notice', 'NUMBER', {
          required: true,
          config: { showIf: { field: 'join', equals: 'no' } },
        }),
      ],
    },
    answers: { join: 'yes', notice: 'garbage' },
    valid: true,
    output: { join: 'yes' },
  },
  {
    name: 'FB-03 visible and empty gives Required on that path',
    snapshot: {
      today: TODAY,
      fields: [
        field('join', 'RADIO', {
          required: true,
          config: {
            options: [
              { value: 'yes', label: 'Y' },
              { value: 'no', label: 'N' },
            ],
          },
        }),
        field('notice', 'NUMBER', {
          required: true,
          config: { showIf: { field: 'join', equals: 'no' } },
        }),
      ],
    },
    answers: { join: 'no' },
    valid: false,
    errors: ['notice'],
  },
  {
    name: 'showIf notEmpty and in',
    snapshot: {
      today: TODAY,
      fields: [
        field('a', 'TEXT'),
        field('b', 'TEXT', { required: true, config: { showIf: { field: 'a', notEmpty: true } } }),
        field('c', 'TEXT', { required: true, config: { showIf: { field: 'a', in: ['x', 'y'] } } }),
      ],
    },
    answers: { a: 'x' },
    valid: false,
    errors: ['b', 'c'],
  },
  {
    name: 'sections take no value',
    snapshot: { today: TODAY, fields: [field('s', 'SECTION'), field('v', 'TEXT')] },
    answers: { v: 'ok' },
    valid: true,
    output: { v: 'ok' },
  },
];

/** Runs a fixture through compileForm and summarises it the same way in every environment. */
export function runFixture(compileForm, fx) {
  const r = compileForm(fx.snapshot, { today: fx.snapshot.today ?? FIXTURE_TODAY }).safeParse(
    fx.answers,
  );
  return r.success
    ? { valid: true, output: r.data }
    : { valid: false, errors: [...new Set(r.error.issues.map((i) => i.path[0]))].sort() };
}
