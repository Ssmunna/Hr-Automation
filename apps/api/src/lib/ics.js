/** RFC 5545 calendar invitations for interview emails (REQUEST on booking and reschedule, CANCEL on cancellation). */
const esc = (v) =>
  String(v ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
const utc = (d) =>
  new Date(d)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');

/** Lines longer than 75 octets continue on the next line, which starts with a space. */
function fold(line) {
  const bytes = Buffer.from(line);
  if (bytes.length <= 75) return line;
  const out = [];
  let rest = line;
  let limit = 75;
  while (Buffer.byteLength(rest) > limit) {
    let cut = Math.min(rest.length, limit);
    while (Buffer.byteLength(rest.slice(0, cut)) > limit) cut -= 1;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut);
    limit = 74; // the leading space takes one octet
  }
  out.push(rest);
  return out.join('\r\n ');
}

export function buildIcs({
  uid,
  method = 'REQUEST',
  sequence = 0,
  startsAt,
  endsAt,
  summary,
  description,
  location,
  url,
  stamp = new Date(),
  organizer,
}) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Second Source//SAF//EN',
    'CALSCALE:GREGORIAN',
    `METHOD:${method}`,
    'BEGIN:VEVENT',
    `UID:${uid}@saf`,
    `SEQUENCE:${sequence}`,
    `DTSTAMP:${utc(stamp)}`,
    `DTSTART:${utc(startsAt)}`,
    `DTEND:${utc(endsAt)}`,
    `SUMMARY:${esc(summary)}`,
    ...(description ? [`DESCRIPTION:${esc(description)}`] : []),
    ...(location ? [`LOCATION:${esc(location)}`] : []),
    ...(url ? [`URL:${url}`] : []),
    ...(organizer ? [`ORGANIZER:mailto:${organizer}`] : []),
    `STATUS:${method === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED'}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}
