import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { get } from '@/lib/api';
import { PageHeader } from '@/components/saf/PageHeader';

/** Inbox links to files (exports) point here: a fresh five-minute signed link is made and the browser downloads it. */
export function DownloadPage() {
  const { id = '' } = useParams();
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [url, setUrl] = useState('');
  useEffect(() => {
    get<{ url: string }>(`/files/${id}/link`)
      .then((l) => {
        setUrl(l.url);
        setState('ready');
        window.location.assign(l.url);
      })
      .catch(() => setState('failed'));
  }, [id]);
  return (
    <>
      <PageHeader title="Download" />
      {state === 'loading' && (
        <p className="text-body text-muted-foreground">Preparing your file…</p>
      )}
      {state === 'ready' && (
        <p className="text-body">
          Your download should start. If it does not,{' '}
          <Button variant="link" asChild>
            <a href={url}>click here</a>
          </Button>
          .
        </p>
      )}
      {state === 'failed' && (
        <p className="text-body text-destructive-text">
          This file is not available to you, or the link expired. Ask for the export again.
        </p>
      )}
    </>
  );
}
