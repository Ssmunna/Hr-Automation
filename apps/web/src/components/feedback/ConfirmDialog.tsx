import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';

/**
 * Destructive or money action. With `requireReason` the confirm button stays disabled until 5+ characters are typed;
 * with `requireText` it stays disabled until that exact word is typed (permanent deletes).
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Go back',
  danger,
  requireReason,
  requireText,
  children,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  requireReason?: boolean;
  requireText?: string;
  /** Extra content under the description (a warning, a list). */
  children?: React.ReactNode;
  onConfirm: (reason: string) => Promise<unknown> | unknown;
}) {
  const [reason, setReason] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const valid =
    (!requireReason || reason.trim().length >= 5) &&
    (!requireText || typed.trim().toLowerCase() === requireText.toLowerCase());
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setReason('');
          setTyped('');
        }
        onOpenChange(o);
      }}
    >
      <DialogContent>
        <DialogTitle>{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
        {children}
        {requireReason && (
          <div className="mt-4 flex flex-col gap-1.5">
            <label htmlFor="confirm-reason" className="text-small font-medium">
              Reason
            </label>
            <Textarea
              id="confirm-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <p className="text-caption text-muted-foreground">At least 5 characters to continue</p>
          </div>
        )}
        {requireText && (
          <div className="mt-4 flex flex-col gap-1.5">
            <label htmlFor="confirm-text" className="text-small font-medium">
              Type <b>{requireText}</b> to confirm
            </label>
            <Input
              id="confirm-text"
              autoComplete="off"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {cancelLabel}
          </Button>
          <Button
            variant={danger ? 'destructive' : 'default'}
            disabled={!valid || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm(reason.trim());
                setReason('');
                setTyped('');
                onOpenChange(false);
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
