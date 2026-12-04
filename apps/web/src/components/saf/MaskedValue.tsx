import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { maskTail } from '@/lib/format';

/** "•••• 4821" plus a Reveal button. `onReveal` fetches the real value (permission-checked and audited by the API). */
export function MaskedValue({
  masked,
  onReveal,
}: {
  masked: string;
  onReveal?: () => Promise<string>;
}) {
  const [value, setValue] = useState<string>();
  const [busy, setBusy] = useState(false);
  return (
    <span className="inline-flex items-center gap-2">
      <span className="tabular-nums">
        {value ?? (masked.startsWith('•') ? masked : maskTail(masked))}
      </span>
      {onReveal && !value && (
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              setValue(await onReveal());
            } finally {
              setBusy(false);
            }
          }}
        >
          Reveal
        </Button>
      )}
    </span>
  );
}
