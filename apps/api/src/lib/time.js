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

/** The instant Dhaka's calendar day starts (00:00 +06:00). */
export const startOfDhakaDay = (isoDate) => new Date(`${isoDate}T00:00:00+06:00`);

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
