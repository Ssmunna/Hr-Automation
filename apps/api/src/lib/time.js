import { randomInt } from 'node:crypto';
// Every "now" in the app goes through here so tests can freeze and advance time.
let offsetMs = 0;
let frozen = null;

export const clock = {
  now: () => frozen ?? new Date(Date.now() + offsetMs),
  freeze(date) {
    frozen = new Date(date);
  },
  advance(ms) {
    if (frozen) frozen = new Date(frozen.getTime() + ms);
    else offsetMs += ms;
  },
  reset() {
    frozen = null;
    offsetMs = 0;
  },
};

// ---- Calendar helpers (Asia/Dhaka has no daylight saving: UTC+6 all year) ----------------------

const DHAKA_OFFSET_MS = 6 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;

/** 'YYYY-MM-DD' of the Dhaka calendar day an instant falls on. */
export const dhakaDate = (instant = clock.now()) =>
  new Date(instant.getTime() + DHAKA_OFFSET_MS).toISOString().slice(0, 10);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "6 Dec, 3:00 PM" in Dhaka time, for short messages and task titles. */
export function dhakaStamp(instant) {
  const d = new Date(instant.getTime() + DHAKA_OFFSET_MS);
  const h = d.getUTCHours();
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${h % 12 || 12}:${mm} ${h < 12 ? 'AM' : 'PM'}`;
}

/** The instant Dhaka's calendar day starts (00:00 +06:00). */
export const startOfDhakaDay = (isoDate) => new Date(`${isoDate}T00:00:00+06:00`);

/** The instant of a Dhaka wall-clock date and time ('2026-12-08', '10:00'). */
export const fromDhaka = (isoDate, hhmm) => new Date(`${isoDate}T${hhmm}:00+06:00`);

export const addDays = (isoDate, n) =>
  new Date(Date.parse(`${isoDate}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** 0 = Sunday … 6 = Saturday, for a calendar date. */
export const weekday = (isoDate) => new Date(`${isoDate}T00:00:00Z`).getUTCDay();

/** rules: { weekendDays: number[], holidays: Set<string> | string[] } */
export function isWorkingDay(isoDate, { weekendDays, holidays }) {
  const h = holidays instanceof Set ? holidays : new Set(holidays);
  return !weekendDays.includes(weekday(isoDate)) && !h.has(isoDate);
}

export function previousWorkingDay(isoDate, rules) {
  let d = isoDate;
  while (!isWorkingDay(d, rules)) d = addDays(d, -1);
  return d;
}

/** Day `day` of the month; if it is not a working day, the previous working day (bank sheet: the 10th). */
export function monthlySendDate(year, month, day, rules) {
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return previousWorkingDay(iso, rules);
}

// ---- Quiet hours and randomised send windows --------------------------------------------------

const minutesOfDay = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
const localMinutes = (instant) =>
  Math.floor(((instant.getTime() + DHAKA_OFFSET_MS) % DAY_MS) / 60000);

/** quiet: { from: '21:00', to: '09:00' } (may span midnight), in Dhaka time. */
export function inQuietHours(instant, quiet) {
  const m = localMinutes(instant);
  const from = minutesOfDay(quiet.from);
  const to = minutesOfDay(quiet.to);
  return from > to ? m >= from || m < to : m >= from && m < to;
}

/** Inside the quiet window → the next time it ends (e.g. 09:00 Dhaka). Otherwise unchanged. */
export function applyQuietHours(instant, quiet) {
  if (!inQuietHours(instant, quiet)) return instant;
  const today = dhakaDate(instant);
  const to = minutesOfDay(quiet.to);
  const endsToday = localMinutes(instant) < to;
  const day = endsToday ? today : addDays(today, 1);
  const hh = String(Math.floor(to / 60)).padStart(2, '0');
  const mm = String(to % 60).padStart(2, '0');
  return new Date(`${day}T${hh}:${mm}:00+06:00`);
}

/**
 * A random minute inside [min, max] minutes after eventTime that is outside quiet hours
 * (e.g. rejection emails: 20–48 h and never at night). `rand(n)` returns an integer in [0, n).
 */
export function pickRunAt(eventTime, minMinutes, maxMinutes, quiet, rand = (n) => randomInt(n)) {
  const from = quiet ? minutesOfDay(quiet.from) : 0;
  const to = quiet ? minutesOfDay(quiet.to) : 0;
  const isQuiet = (m) => (quiet ? (from > to ? m >= from || m < to : m >= from && m < to) : false);
  const base = eventTime.getTime() + DHAKA_OFFSET_MS;
  const minuteOf = (k) => Math.floor(((base + k * 60000) % DAY_MS) / 60000);
  let count = 0;
  for (let k = minMinutes; k <= maxMinutes; k += 1) if (!isQuiet(minuteOf(k))) count += 1;
  if (count === 0)
    return applyQuietHours(new Date(eventTime.getTime() + minMinutes * 60000), quiet);
  let target = rand(count);
  for (let k = minMinutes; k <= maxMinutes; k += 1) {
    if (isQuiet(minuteOf(k))) continue;
    if (target === 0) return new Date(eventTime.getTime() + k * 60000);
    target -= 1;
  }
}
