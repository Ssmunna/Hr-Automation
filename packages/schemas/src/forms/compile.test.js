import { describe, it, expect } from 'vitest';
import {
  compileForm,
  formFixtures,
  runFixture,
  buildSnapshot,
  diffSnapshots,
  validateSnapshot,
} from '../index.js';

describe('formatted text (RICH_TEXT)', () => {
  const snapshot = (over = {}) => ({
    fields: [{ key: 'about', label: 'About', type: 'RICH_TEXT', required: true, config: over }],
  });
  it('an editor that was cleared is not an answer', () => {
    for (const empty of ['<p></p>', '<p> </p>', '<ul><li><p></p></li></ul>', '']) {
      const r = compileForm(snapshot()).safeParse({ about: empty });
      expect(r.success).toBe(false);
      expect(r.error.issues[0].message).toBe('Required');
    }
  });
  it('keeps the markup and counts only the visible text against the limit', () => {
    const html = '<p><strong>Ten</strong> chars</p>';
    expect(compileForm(snapshot({ maxLength: 10 })).safeParse({ about: html }).data).toEqual({
      about: html,
    });
    const long = compileForm(snapshot({ maxLength: 5 })).safeParse({ about: html });
    expect(long.error.issues[0].message).toBe('Use at most 5 characters');
  });
});

describe('compileForm (FB-01 … FB-04, FB-10)', () => {
  for (const fx of formFixtures) {
    it(fx.name, () => {
      const result = runFixture(compileForm, fx);
      expect(result.valid).toBe(fx.valid);
      if (fx.valid) expect(result.output).toEqual(fx.output);
      else expect(result.errors).toEqual([...fx.errors].sort());
    });
  }

  it('error messages are field specific and readable', () => {
    const r = compileForm({
      fields: [{ key: 'age', label: 'Age', type: 'NUMBER', required: true, config: { min: 18 } }],
    }).safeParse({ age: 10 });
    expect(r.error.issues[0]).toMatchObject({ path: ['age'], message: 'Must be at least 18' });
  });

  it('a broken field config fails when compiling, not later', () => {
    expect(() => compileForm({ fields: [{ key: 'x', type: 'SELECT', config: {} }] })).toThrow(
      /options/,
    );
  });
});

describe('snapshot helpers', () => {
  const f = (key, over = {}) => ({
    key,
    label: key,
    type: 'TEXT',
    required: false,
    position: 1,
    config: {},
    isSensitive: false,
    systemKey: null,
    ...over,
  });

  it('buildSnapshot orders by position and normalises', () => {
    const s = buildSnapshot([f('b', { position: 2 }), f('a', { position: 1 })]);
    expect(s.fields.map((x) => x.key)).toEqual(['a', 'b']);
  });

  it('diffSnapshots reports added, removed, changed and reordered fields', () => {
    const before = buildSnapshot([
      f('a', { position: 1 }),
      f('b', { position: 2 }),
      f('c', { position: 3 }),
    ]);
    const after = buildSnapshot([
      f('c', { position: 1 }),
      f('a', { position: 2, label: 'A!' }),
      f('d', { position: 3 }),
    ]);
    expect(diffSnapshots(before, after)).toMatchObject({
      added: ['d'],
      removed: ['b'],
      changed: [{ key: 'a', fields: ['label'] }],
    });
    const moved = buildSnapshot([
      f('b', { position: 1 }),
      f('a', { position: 2 }),
      f('c', { position: 3 }),
    ]);
    expect(diffSnapshots(before, moved).reordered).toBe(true);
    expect(diffSnapshots(null, before).added).toEqual(['a', 'b', 'c']);
  });

  it('validateSnapshot finds structural problems', () => {
    const bad = buildSnapshot([
      f('a', { position: 1, systemKey: 'x.y' }),
      f('a', { position: 2 }),
      f('Bad Key', { position: 3 }),
      f('d', { position: 4, config: { showIf: { field: 'later', equals: 1 } } }),
      f('later', { position: 5 }),
    ]);
    const problems = validateSnapshot(bad).join(' | ');
    expect(problems).toMatch(/duplicate key/);
    expect(problems).toMatch(/system field must stay required/);
    expect(problems).toMatch(/Bad Key: key must be/);
    expect(problems).toMatch(/d: "show if" must point at a field above it/);
    expect(validateSnapshot(buildSnapshot([]))).toContain('The form has no fields');
    expect(validateSnapshot(buildSnapshot([f('ok', { position: 1 })]))).toEqual([]);
  });
});
