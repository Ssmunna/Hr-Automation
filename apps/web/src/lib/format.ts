const TZ = 'Asia/Dhaka';

const fmt = (opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: TZ, ...opts });
const dateFmt = fmt({ day: 'numeric', month: 'short', year: 'numeric' });
const timeFmt = fmt({ hour: 'numeric', minute: '2-digit', hour12: true });

const toDate = (v: string | Date) => (v instanceof Date ? v : new Date(v));

/** "3 Dec 2026" in Dhaka time. */
export const formatDate = (v: string | Date) => dateFmt.format(toDate(v));
/** "3 Dec 2026, 9:02 AM" in Dhaka time. */
export const formatDateTime = (v: string | Date) =>
  `${dateFmt.format(toDate(v))}, ${timeFmt.format(toDate(v)).toUpperCase()}`;

export const formatBDT = (amount: number | string) =>
  `৳ ${Number(amount).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/** "in 18 h", "5 min ago" */
export function relativeTime(v: string | Date, now = new Date()) {
  const diff = toDate(v).getTime() - now.getTime();
  const abs = Math.abs(diff);
  const unit =
    abs < 3600e3
      ? [Math.round(abs / 60e3), 'min']
      : abs < 86400e3
        ? [Math.round(abs / 3600e3), 'h']
        : [Math.round(abs / 86400e3), 'd'];
  const text = `${unit[0]} ${unit[1]}`;
  return diff >= 0 ? `in ${text}` : `${text} ago`;
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');

/** "•••• 4821": the same masking the API uses. */
export const maskTail = (value: string) => (value.length <= 4 ? '••••' : `•••• ${value.slice(-4)}`);
