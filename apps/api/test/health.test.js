import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { buildApp } from '../src/app.js';

describe('GET /api/v1/health', () => {
  it('returns ok with the version', async () => {
    const res = await request(buildApp({ version: 'test' })).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', version: 'test' });
  });
});
