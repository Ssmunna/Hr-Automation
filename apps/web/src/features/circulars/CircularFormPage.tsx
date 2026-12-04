import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Select } from '@/components/ui/input';
import { PageHeader } from '@/components/saf/PageHeader';
import { Field } from '@/components/saf/Field';
import { Panel } from '@/components/saf/Panel';
import { Banner } from '@/components/saf/Banner';
import { DynamicForm } from '@/components/dynamic-form/DynamicForm';
import { ErrorState, LoadingState } from '@/components/feedback/States';
import { RequirePermission } from '@/app/guards';
import { send } from '@/lib/api';
import { useMe } from '@/features/auth/useMe';
import { useDepartments, useLocations } from '@/features/admin/hooks';
import { useCircular, useCircularForm, type CircularDetail } from './hooks';

/** New circular, or edit when the route has an id. The circular form comes from the form engine; department and location are picked here. */
function CircularFormContent() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const editing = Boolean(id);
  const existing = useCircular(id ?? '');
  const createForm = useCircularForm();
  const departments = useDepartments();
  const locations = useLocations();
  const [departmentId, setDepartmentId] = useState<number | undefined>();
  const [locationId, setLocationId] = useState<number | null | undefined>();
  const [deptError, setDeptError] = useState<string>();

  const circular: CircularDetail | undefined = editing ? existing.data : undefined;
  const snapshot = editing ? circular?.snapshot : createForm.data?.snapshot;
  const loading = editing ? existing.isLoading : createForm.isLoading;
  const failed = editing ? existing.isError : createForm.isError;

  const allowedDepartments = (departments.data ?? []).filter(
    (d) =>
      me?.permissions.includes('circular.create') ||
      me?.departmentPermissions['circular.create']?.includes(d.id),
  );
  const currentDepartment = departmentId ?? circular?.departmentId;
  const currentLocation =
    locationId === undefined ? (circular?.officeLocationId ?? null) : locationId;
  const locked = editing && circular?.counts && Object.keys(circular.counts).length > 0;

  const onSubmit = async (answers: Record<string, unknown>) => {
    if (!currentDepartment) {
      setDeptError('Choose a department');
      throw new Error('department');
    }
    setDeptError(undefined);
    const saved = editing
      ? await send<{ id: string }>('PATCH', `/circulars/${id}`, {
          answers,
          version: circular!.version,
          departmentId: currentDepartment,
          officeLocationId: currentLocation,
        })
      : await send<{ id: string }>('POST', '/circulars', {
          versionId: createForm.data!.versionId,
          answers,
          departmentId: currentDepartment,
          officeLocationId: currentLocation,
        });
    await qc.invalidateQueries({ queryKey: ['circulars'] });
    toast.success(
      editing ? 'Circular saved.' : 'Draft saved. Submit it for HR approval when it is ready.',
    );
    navigate(`/app/circulars/${saved.id}`);
  };

  return (
    <>
      <PageHeader
        crumbs={[
          { label: 'Hiring' },
          { label: 'Circulars', to: '/app/circulars' },
          { label: editing ? (circular?.title ?? 'Edit') : 'New circular' },
        ]}
        title={editing ? 'Edit circular' : 'New circular'}
        subtitle={
          editing ? circular?.code : 'Fill in the circular. HR approves it before it goes live.'
        }
      />
      {loading && <LoadingState rows={6} />}
      {failed && (
        <ErrorState
          what="the circular form"
          onRetry={() => (editing ? existing.refetch() : createForm.refetch())}
        />
      )}
      {snapshot && (
        <div className="grid max-w-3xl gap-4">
          {circular?.status === 'RETURNED' && circular.returnComment && (
            <Banner kind="amber" title="HR returned this circular">
              {circular.returnComment}
            </Banner>
          )}
          <Panel title="Where">
            <div className="grid grid-cols-2 gap-4">
              <Field
                label="Department"
                error={deptError}
                hint={locked ? 'Locked: candidates have already applied' : undefined}
              >
                <Select
                  value={currentDepartment ?? ''}
                  disabled={Boolean(locked)}
                  onChange={(e) =>
                    setDepartmentId(e.target.value ? Number(e.target.value) : undefined)
                  }
                >
                  <option value="">Choose…</option>
                  {(editing ? (departments.data ?? []) : allowedDepartments).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Interview location (optional)">
                <Select
                  value={currentLocation ?? ''}
                  onChange={(e) => setLocationId(e.target.value ? Number(e.target.value) : null)}
                >
                  <option value="">Default location</option>
                  {locations.data?.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </Panel>
          <Panel title="Circular">
            <DynamicForm
              key={circular?.id ?? 'new'}
              snapshot={snapshot}
              defaultValues={circular?.answers}
              onSubmit={onSubmit}
              submitLabel={editing ? 'Save changes' : 'Save draft'}
            />
          </Panel>
        </div>
      )}
    </>
  );
}

export const CircularFormPage = () => (
  <RequirePermission anyOf="circular.create">
    <CircularFormContent />
  </RequirePermission>
);
