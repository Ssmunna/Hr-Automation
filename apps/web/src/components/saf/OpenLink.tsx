import { ExternalLink } from 'lucide-react';

/** Only web addresses are ever opened: nothing a candidate typed can become `javascript:` or similar. */
export const safeHref = (value: unknown): string | null => {
  try {
    const u = new URL(String(value ?? '').trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
};

/** The address as text, with an Open button that loads it in a new tab (the CV page stays where it is). */
export function OpenLink({ href, className }: { href: string; className?: string }) {
  return (
    <span className={className ?? 'flex flex-wrap items-center gap-2'}>
      <span className="break-all">{href}</span>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Open ${href} in a new tab`}
        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-input bg-background px-2 text-small font-medium text-foreground hover:bg-muted"
      >
        Open <ExternalLink className="size-3.5" aria-hidden />
      </a>
    </span>
  );
}
