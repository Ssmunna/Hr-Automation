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
