import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Skeleton } from '@/components/ui/skeleton';
import { DynamicForm } from '@/components/dynamic-form/DynamicForm';
import { ApiError, api, uploadPublicFile } from '@/lib/api';
import { useApplyForm } from './apply';

const Notice = ({
  title,
  text,
  link,
}: {
  title: string;
  text: string;
  link?: { to: string; label: string };
}) => (
  <div className="mx-auto max-w-md rounded-lg border border-border bg-card p-8 text-center">
    <p className="text-h2 font-semibold">{title}</p>
    <p className="mt-2 text-body text-muted-foreground">{text}</p>
    {link && (
      <Link to={link.to} className="mt-4 inline-block font-medium text-primary hover:underline">
        {link.label}
      </Link>
    )}
  </div>
);

export function ApplyPage() {
  const { slug = '' } = useParams();
  const navigate = useNavigate();
  const form = useApplyForm(slug);
  const [already, setAlready] = useState(false);
  useEffect(() => {
    document.title = form.data ? `Apply for ${form.data.circular.title}` : 'Apply';
  }, [form.data]);

  if (already) {
    return (
      <Notice
        title="You have already applied"
        text="We found an application with this email for this position. We sent your status link to that email, so you can follow it."
        link={{ to: '/jobs', label: 'See other open positions' }}
      />
    );
  }
  if (form.isLoading)
    return (
      <div className="grid gap-4">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-64" />
      </div>
    );
  if (form.isError) {
    const status = form.error instanceof ApiError ? form.error.status : 0;
    if (status === 409)
      return (
        <Notice
          title="This position is closed"
          text="We are no longer taking applications for it."
          link={{ to: '/jobs', label: 'See all open positions' }}
        />
      );
    if (status === 404)
      return (
        <Notice
          title="We couldn’t find this position"
          text="The link may be old."
          link={{ to: '/jobs', label: 'See all open positions' }}
        />
      );
    return <Notice title="Something went wrong" text="Please reload the page in a moment." />;
  }
  const f = form.data!;

  return (
    <div className="mx-auto max-w-2xl pb-8">
      <h1 className="text-title font-semibold">Apply for {f.circular.title}</h1>
      <p className="mt-1 mb-5 text-body text-muted-foreground">
        It takes about 5 minutes. Fields marked * are required.
      </p>
      <DynamicForm
        cards
        steps
        errorSummary
        snapshot={f.snapshot}
        submitLabel="Send my application"
        upload={(file) => uploadPublicFile(file, f.uploadToken)}
        onSubmit={async (answers) => {
          try {
            const res = await api<{ data: { statusUrl: string } }>(
              `/public/jobs/${slug}/applications`,
              {
                method: 'POST',
                body: { versionId: f.versionId, answers },
                headers: { 'X-Upload-Token': f.uploadToken },
              },
            );
            navigate(`/apply/${slug}/done`, {
              replace: true,
              state: { statusUrl: res.data.statusUrl },
            });
          } catch (e) {
            if (
              e instanceof ApiError &&
              e.status === 409 &&
              e.body.details?.[0]?.reason === 'ALREADY_APPLIED'
            ) {
              setAlready(true);
              return;
            }
            throw e;
          }
        }}
      />
    </div>
  );
}
