/** Only web addresses are ever opened: nothing a candidate typed can become `javascript:` or similar. */
export const safeHref = (value: unknown): string | null => {
  try {
    const u = new URL(String(value ?? '').trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
};

/** The address itself is the link: one click loads it in a new tab (the page you are on stays where it is). */
export function OpenLink({ href, className }: { href: string; className?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title="Opens in a new tab"
      className={
        className ??
        'break-all font-medium text-primary underline underline-offset-2 hover:text-primary/80'
      }
    >
      {href}
    </a>
  );
}
