import { describe, it, expect } from 'vitest';
import { QUEUES, defaultJobOptions } from '../src/queue/queues.js';

describe('finished jobs in Redis are capped', () => {
  it('every queue limits completed and failed jobs by count as well as age', () => {
    for (const name of Object.keys(QUEUES)) {
      const o = defaultJobOptions(name);
      expect(o.removeOnComplete, name).toMatchObject({
        age: expect.any(Number),
        count: expect.any(Number),
      });
      expect(o.removeOnFail, name).toMatchObject({
        age: expect.any(Number),
        count: expect.any(Number),
      });
      expect(o.removeOnComplete.count, name).toBeLessThanOrEqual(2000);
    }
  });

  it('the outbox relay (every 2 seconds) keeps only a few hundred', () => {
    expect(defaultJobOptions('outbox').removeOnComplete.count).toBeLessThanOrEqual(200);
  });
});
