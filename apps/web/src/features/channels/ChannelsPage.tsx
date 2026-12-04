import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Banner } from '@/components/saf/Banner';
import { PageHeader } from '@/components/saf/PageHeader';
import { StatusBadge } from '@/components/saf/StatusBadge';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { ErrorState, LoadingState } from '@/components/feedback/States';
import { api, get } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { errorMessage, post } from '@/features/admin/hooks';

interface Channels {
  telegram: { available: boolean; connected: boolean; disabled: boolean };
}
interface Link {
  deepLink: string;
  expiresAt: string;
}

/** The person's own notification channels. Telegram: press the button, the bot confirms, done (H-21). */
export function ChannelsPage() {
  const qc = useQueryClient();
  const [link, setLink] = useState<Link | null>(null);
  const [qr, setQr] = useState('');
  const [confirm, setConfirm] = useState(false);
  const q = useQuery({
    queryKey: ['me', 'channels'],
    queryFn: () => get<Channels>('/me/channels'),
    // While the link is open, keep checking so the page flips to "Connected" by itself.
    refetchInterval: link ? 3000 : false,
  });
  useEffect(() => {
    if (q.data?.telegram.connected && link) setLink(null);
  }, [q.data, link]);
  useEffect(() => {
    if (!link) return setQr('');
    QRCode.toString(link.deepLink, { type: 'svg', margin: 1, width: 160 })
      .then(setQr)
      .catch(() => setQr(''));
  }, [link]);

  if (q.isLoading) return <LoadingState rows={3} />;
  if (q.isError || !q.data) return <ErrorState what="your channels" onRetry={() => q.refetch()} />;
  const t = q.data.telegram;
  const refresh = () => qc.invalidateQueries({ queryKey: ['me', 'channels'] });

  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Profile' }, { label: 'Notification channels' }]}
        title="Notification channels"
        subtitle="Where SAF can reach you besides email and the inbox"
      />
      <section
        aria-label="Telegram"
        className="max-w-xl rounded-lg border border-border bg-card p-5"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lead font-semibold">Telegram</h2>
          {t.connected ? (
            <StatusBadge label="Connected" tone="green" />
          ) : t.disabled ? (
            <StatusBadge label="Stopped" tone="amber" />
          ) : (
            <StatusBadge label="Not connected" tone="grey" />
          )}
        </div>
        <p className="mt-2 text-body text-muted-foreground">
          Get your daily task list as a Telegram message. Approvals still happen in SAF: the message
          carries a link.
        </p>
        {!t.available && (
          <Banner kind="amber" className="mt-4" title="Telegram is not set up yet">
            An admin needs to connect the SAF bot first.
          </Banner>
        )}
        {t.disabled && !t.connected && (
          <Banner kind="amber" className="mt-4" title="SAF could not reach your Telegram">
            The bot was blocked or the chat was removed, so SAF stopped sending there. Connect again
            to resume.
          </Banner>
        )}
        {t.available && !t.connected && !link && (
          <Button
            className="mt-4"
            onClick={async () => {
              try {
                setLink(await post<Link>('/me/channels/telegram/link'));
              } catch (e) {
                toast.error(errorMessage(e));
              }
            }}
          >
            Connect Telegram
          </Button>
        )}
        {link && (
          <div className="mt-4 grid gap-3">
            <Button asChild>
              <a href={link.deepLink} target="_blank" rel="noreferrer">
                Open Telegram and press Start
              </a>
            </Button>
            {qr && (
              <div
                role="img"
                aria-label="QR code for the Telegram link"
                className="w-40 rounded-md border border-border bg-white p-1"
                dangerouslySetInnerHTML={{ __html: qr }}
              />
            )}
            <p className="text-small text-muted-foreground">
              On your phone? Scan the code. The link works once and expires at{' '}
              {formatDateTime(link.expiresAt)}. This page updates when the bot confirms.
            </p>
          </div>
        )}
        {t.connected && (
          <Button variant="outline" className="mt-4" onClick={() => setConfirm(true)}>
            Disconnect
          </Button>
        )}
      </section>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        danger
        title="Disconnect Telegram?"
        description="You will stop getting SAF messages there. You can connect again any time."
        confirmLabel="Disconnect"
        onConfirm={async () => {
          try {
            await api('/me/channels/telegram', { method: 'DELETE' });
            toast.success('Disconnected.');
          } catch (e) {
            toast.error(errorMessage(e));
          }
          setConfirm(false);
          await refresh();
        }}
      />
    </>
  );
}
