import { formatDateTime, relativeTime } from '@/lib/format';

export function RelativeTime({ value }: { value: string | Date }) {
  return (
    <time dateTime={new Date(value).toISOString()} title={`${formatDateTime(value)} · Dhaka time`}>
      {relativeTime(value)}
    </time>
  );
}
