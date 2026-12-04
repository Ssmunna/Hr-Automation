// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { compileForm, formFixtures, runFixture } from '@saf/schemas';

// FB-10: the browser build of the compiler gives the same result as the API for every shared fixture.
describe('compileForm in the web (jsdom)', () => {
  it('runs in a browser-like environment', () => {
    expect(typeof window).toBe('object');
  });

  for (const fx of formFixtures) {
    it(fx.name, () => {
      const result = runFixture(compileForm, fx);
      expect(result.valid).toBe(fx.valid);
      if (fx.valid) expect(result.output).toEqual(fx.output);
      else expect(result.errors).toEqual([...(fx.errors ?? [])].sort());
    });
  }
});
