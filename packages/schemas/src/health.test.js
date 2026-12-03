import { describe, it, expect } from 'vitest';
import { healthSchema } from './health.js';

describe('healthSchema', () => {
  it('accepts a valid payload', () => {
    expect(healthSchema.parse({ status: 'ok', version: 'dev' }).status).toBe('ok');
  });
  it('rejects an unknown status', () => {
    expect(healthSchema.safeParse({ status: 'x', version: 'dev' }).success).toBe(false);
  });
});
