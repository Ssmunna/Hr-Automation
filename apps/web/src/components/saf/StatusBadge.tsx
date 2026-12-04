import { cn } from '@/lib/cn';
import { statusInfo, type StatusKind, type Tone } from '@/lib/status';

const TONES: Record<Tone, string> = {
  grey: 'bg-tone-grey-bg text-tone-grey-fg [&>i]:bg-tone-grey-dot',
  blue: 'bg-tone-blue-bg text-tone-blue-fg [&>i]:bg-tone-blue-dot',
  amber: 'bg-tone-amber-bg text-tone-amber-fg [&>i]:bg-tone-amber-dot',
  green: 'bg-tone-green-bg text-tone-green-fg [&>i]:bg-tone-green-dot',
  red: 'bg-tone-red-bg text-tone-red-fg [&>i]:bg-tone-red-dot',
};

/** Dot + word, never colour alone. `subline` is the small muted text under the badge. */
export function StatusBadge({
  kind,
  code,
  label,
  tone,
  subline,
}: {
  kind?: StatusKind;
  code?: string;
  label?: string;
  tone?: Tone;
  subline?: string;
}) {
  const info = kind && code ? statusInfo(kind, code) : { label: label ?? '', tone: tone ?? 'grey' };
  return (
    <span className="inline-flex flex-col items-start gap-0.5">
      <span
        className={cn(
          'inline-flex h-[22px] items-center gap-1.5 rounded-full px-2.5 text-caption font-medium',
          TONES[info.tone],
        )}
      >
        <i className="size-1.5 rounded-full" aria-hidden />
        {info.label}
      </span>
      {subline && <span className="text-caption text-muted-foreground">{subline}</span>}
    </span>
  );
}
