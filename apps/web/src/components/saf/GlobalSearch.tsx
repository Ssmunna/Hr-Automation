import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/cn';
import { get } from '@/lib/api';

interface Hit {
  id: string;
  title: string;
  subtitle: string;
  url: string;
}
interface Results {
  candidates: Hit[];
  circulars: Hit[];
}

/** Ctrl K / ⌘K: two letters or more, 250 ms after the last key; arrows move, Enter opens (H-22). */
export function GlobalSearch({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);
  useEffect(() => {
    if (!open) {
      setText('');
      setQ('');
    }
  }, [open]);

  const res = useQuery({
    queryKey: ['search', q],
    queryFn: () => get<Results>(`/search?q=${encodeURIComponent(q)}`),
    enabled: open && q.length >= 2,
    staleTime: 30_000,
  });
  const groups: { label: string; hits: Hit[] }[] = [
    { label: 'Candidates', hits: res.data?.candidates ?? [] },
    { label: 'Circulars', hits: res.data?.circulars ?? [] },
  ].filter((g) => g.hits.length);
  const flat = groups.flatMap((g) => g.hits);
  useEffect(() => setActive(0), [res.data]);

  function go(hit: Hit) {
    onOpenChange(false);
    navigate(hit.url);
  }
  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, flat.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter' && flat[active]) {
      e.preventDefault();
      go(flat[active]);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="top-[20%] max-w-xl -translate-y-0 p-0"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          input.current?.focus();
        }}
      >
        <DialogTitle className="sr-only">Search</DialogTitle>
        <DialogDescription className="sr-only">Find candidates and circulars</DialogDescription>
        <div className="flex items-center gap-2 border-b border-border px-4">
          <Search className="size-4 text-faint" aria-hidden />
          <input
            ref={input}
            role="combobox"
            aria-expanded={flat.length > 0}
            aria-controls="search-results"
            aria-label="Search people, circulars, records"
            placeholder="Search people, circulars, records"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKey}
            className="h-12 flex-1 bg-transparent text-body outline-none placeholder:text-faint"
          />
        </div>
        <div id="search-results" role="listbox" className="max-h-80 overflow-y-auto p-2">
          {q.length < 2 && (
            <p className="p-3 text-small text-muted-foreground">Type at least 2 letters.</p>
          )}
          {q.length >= 2 && res.isLoading && (
            <p className="p-3 text-small text-muted-foreground">Searching…</p>
          )}
          {q.length >= 2 && res.isError && (
            <p className="p-3 text-small text-destructive">Search failed. Try again.</p>
          )}
          {q.length >= 2 && res.data && flat.length === 0 && (
            <p className="p-3 text-small text-muted-foreground">Nothing found for “{q}”.</p>
          )}
          {groups.map((g) => (
            <div key={g.label} role="group" aria-label={g.label}>
              <p className="px-3 pb-1 pt-2 text-small font-medium text-muted-foreground">
                {g.label}
              </p>
              {g.hits.map((h) => {
                const i = flat.indexOf(h);
                return (
                  <button
                    key={`${g.label}-${h.id}`}
                    type="button"
                    role="option"
                    aria-selected={i === active}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => go(h)}
                    className={cn(
                      'flex w-full flex-col rounded-md px-3 py-2 text-left',
                      i === active && 'bg-primary-tint',
                    )}
                  >
                    <span className="text-body font-medium">{h.title}</span>
                    <span className="text-small text-muted-foreground">{h.subtitle}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
