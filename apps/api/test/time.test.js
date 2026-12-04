import { describe, it, expect } from 'vitest';
import {
  addDays,
  dhakaDate,
  isWorkingDay,
  monthlySendDate,
  previousWorkingDay,
  startOfDhakaDay,
  weekday,
} from '../src/lib/time.js';

const rules = (holidays = []) => ({ weekendDays: [5, 6], holidays: new Set(holidays) });

describe('calendar helpers', () => {
  it('works in Dhaka time: 20:00 UTC is already the next day in Dhaka', () => {
    expect(dhakaDate(new Date('2026-12-07T20:00:00Z'))).toBe('2026-12-08');
    expect(dhakaDate(new Date('2026-12-07T17:59:00Z'))).toBe('2026-12-07');
    expect(startOfDhakaDay('2026-12-08').toISOString()).toBe('2026-12-07T18:00:00.000Z');
  });

  it('knows weekdays and working days (weekend Fri+Sat)', () => {
    expect(weekday('2026-12-11')).toBe(5);
    expect(isWorkingDay('2026-12-11', rules())).toBe(false);
    expect(isWorkingDay('2026-12-13', rules())).toBe(true);
    expect(isWorkingDay('2026-12-16', rules(['2026-12-16']))).toBe(false);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('SA-06: day 10 on a Saturday moves to Thursday the 8th', () => {
    expect(weekday('2027-04-10')).toBe(6);
    expect(monthlySendDate(2027, 4, 10, rules())).toBe('2027-04-08');
  });

  it('SA-07: day 10 a Thursday holiday moves to Wednesday the 9th', () => {
    expect(weekday('2026-12-10')).toBe(4);
    expect(monthlySendDate(2026, 12, 10, rules(['2026-12-10']))).toBe('2026-12-09');
  });

  it('a working day stays; a Sunday 10th stays (10 Jan 2027)', () => {
    expect(monthlySendDate(2027, 1, 10, rules())).toBe('2027-01-10');
    expect(previousWorkingDay('2026-12-13', rules())).toBe('2026-12-13');
  });

  it('skips a holiday that follows a weekend', () => {
    expect(previousWorkingDay('2026-12-12', rules(['2026-12-10']))).toBe('2026-12-09');
  });
});

import { applyQuietHours, inQuietHours, pickRunAt } from '../src/lib/time.js';

describe('quiet hours and random windows (NT-04, NT-05)', () => {
  const quiet = { from: '21:00', to: '09:00' };
  const dhaka = (s) => new Date(`${s}+06:00`);

  it('knows the quiet window, which spans midnight', () => {
    expect(inQuietHours(dhaka('2026-12-07T21:00:00'), quiet)).toBe(true);
    expect(inQuietHours(dhaka('2026-12-07T08:59:00'), quiet)).toBe(true);
    expect(inQuietHours(dhaka('2026-12-07T09:00:00'), quiet)).toBe(false);
    expect(inQuietHours(dhaka('2026-12-07T20:59:00'), quiet)).toBe(false);
  });

  it('NT-04: a 600-minute delay from 14:00 lands at 00:00 and moves to 09:00 next day', () => {
    const sendAt = new Date(dhaka('2026-12-07T14:00:00').getTime() + 600 * 60000);
    expect(sendAt.toISOString()).toBe(dhaka('2026-12-08T00:00:00').toISOString());
    expect(applyQuietHours(sendAt, quiet).toISOString()).toBe(
      dhaka('2026-12-08T09:00:00').toISOString(),
    );
  });

  it('an evening time moves to next morning; a daytime time stays', () => {
    expect(applyQuietHours(dhaka('2026-12-07T22:30:00'), quiet).toISOString()).toBe(
      dhaka('2026-12-08T09:00:00').toISOString(),
    );
    const noon = dhaka('2026-12-07T12:00:00');
    expect(applyQuietHours(noon, quiet)).toBe(noon);
  });

  it('NT-05: 10,000 picks from a 20–48 h window are inside the window and never in quiet hours', () => {
    const event = dhaka('2026-12-07T23:17:00');
    const lo = event.getTime() + 1200 * 60000;
    const hi = event.getTime() + 2880 * 60000;
    for (let i = 0; i < 10_000; i++) {
      const t = pickRunAt(event, 1200, 2880, quiet);
      expect(t.getTime()).toBeGreaterThanOrEqual(lo);
      expect(t.getTime()).toBeLessThanOrEqual(hi);
      expect(inQuietHours(t, quiet)).toBe(false);
    }
  });

  it('picks are spread over the allowed minutes, not stuck on one', () => {
    const event = dhaka('2026-12-07T10:00:00');
    const seen = new Set(
      Array.from({ length: 200 }, () => pickRunAt(event, 1200, 2880, quiet).getTime()),
    );
    expect(seen.size).toBeGreaterThan(50);
  });
});
