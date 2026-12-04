import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { Skeleton } from '@/components/ui/skeleton';
import { DynamicForm } from '@/components/dynamic-form/DynamicForm';
import { ApiError, api, uploadPublicFile } from '@/lib/api';
import { useEditView } from './apply';

export function EditApplicationPage() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const view = useEditView(token);
  if (view.isLoading) return <Skeleton className="h-96" />;
  if (view.isError || !view.data) {
    const closed = view.error instanceof ApiError && view.error.status === 409;
    return (
      <div className="mx-auto max-w-md rounded-lg border border-border bg-card p-8 text-center">
        <p className="text-h2 font-semibold">
          {closed ? 'Your application is being reviewed' : 'This link is not valid any more'}
        </p>
        <p className="mt-2 text-body text-muted-foreground">
          {closed ? 'It can no longer be edited.' : 'Check the latest email we sent you.'}
        </p>
        <Link
          to={`/status/${token}`}
          className="mt-4 inline-block font-medium text-primary hover:underline"
        >
          Back to your application
        </Link>
      </div>
    );
  }
  const v = view.data;
  return (
    <div className="mx-auto max-w-xl pb-8">
      <h1 className="text-title font-semibold">Edit your application</h1>
      <p className="mt-1 mb-5 text-body text-muted-foreground">
        {v.circularTitle}. Your national ID stays as you gave it unless you type it again.
      </p>
      <DynamicForm
        cards
        errorSummary
        snapshot={v.snapshot}
        defaultValues={v.answers}
        submitLabel="Save changes"
        upload={(file) => uploadPublicFile(file, v.uploadToken)}
        onSubmit={async (answers) => {
          await api(`/public/status/${token}/application`, {
            method: 'PUT',
            body: { answers, revision: v.revision },
            headers: { 'X-Upload-Token': v.uploadToken },
          });
          toast.success('Your application was updated.');
          navigate(`/status/${token}`);
        }}
      />
    </div>
  );
}
