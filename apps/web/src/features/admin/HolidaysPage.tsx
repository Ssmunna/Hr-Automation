import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { PageHeader } from '@/components/saf/PageHeader';
import { Panel } from '@/components/saf/Panel';
import { Field } from '@/components/saf/Field';
import { DataTable } from '@/components/data-table/DataTable';
import { RequirePermission } from '@/app/guards';
import { ApiError } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { qk } from '@/lib/queryKeys';
import { del, post, useAction, useHolidays, useSettings } from './hooks';
import { SettingRowEditor } from './SettingsPage';

function HolidaysContent() {
  const [year, setYear] = useState(new Date().getFullYear());
  const holidays = useHolidays(year);
  const settings = useSettings();
  const weekend = settings.data?.find((s) => s.key === 'calendar.weekend_days');
  const form = useForm<{ date: string; name: string }>({ defaultValues: { date: '', name: '' } });
  const add = useAction((v: { date: string; name: string }) => post('/holidays', v), {
    success: 'Holiday added.',
    invalidate: [qk.holidays],
  });
  const remove = useAction((date: string) => del(`/holidays/${date}`), {
    success: 'Holiday removed.',
    invalidate: [qk.holidays],
  });
  const years = [year - 1, year, year + 1, year + 2];

  const submit = form.handleSubmit(async (v) => {
    try {
      await add.mutateAsync(v);
      form.reset({ date: '', name: '' });
    } catch (e) {
      if (e instanceof ApiError) form.setError('date', { message: e.message });
    }
  });

  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Configuration' }, { label: 'Holidays & weekend' }]}
        title="Holidays & weekend"
        subtitle="Reminders and the bank send date skip these days."
        showTimezone
      />
      <div className="flex flex-col gap-4">
        {weekend && (
          <Panel title="Weekend">
            <SettingRowEditor
              key={JSON.stringify(weekend.value)}
              setting={{ ...weekend, label: 'Weekend days' }}
            />
          </Panel>
        )}
        <Panel
          title="Public holidays"
          action={
            <Select
              aria-label="Year"
              className="w-28"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
            >
              {years.map((y) => (
                <option key={y}>{y}</option>
              ))}
            </Select>
          }
        >
          <form onSubmit={submit} className="mb-4 flex items-start gap-3" noValidate>
            <Field label="Date" error={form.formState.errors.date?.message}>
              <Input type="date" {...form.register('date', { required: 'Choose a date' })} />
            </Field>
            <Field label="Name" className="w-72">
              <Input {...form.register('name', { required: true, minLength: 2 })} />
            </Field>
            <Button type="submit" className="mt-[26px]" disabled={add.isPending}>
              Add holiday
            </Button>
          </form>
          <p className="mb-3 text-small text-muted-foreground">
            Eid and other holidays that follow the moon are added here once the government list is
            out.
          </p>
          <DataTable
            rows={holidays.data}
            rowKey={(h) => h.date}
            loading={holidays.isLoading}
            error={holidays.isError}
            onRetry={() => holidays.refetch()}
            empty={{ title: `No holidays in ${year}`, text: 'Add the days the office is closed.' }}
            columns={[
              { header: 'Date', cell: (h) => formatDate(h.date) },
              { header: 'Name', cell: (h) => <span className="font-medium">{h.name}</span> },
              {
                header: '',
                className: 'text-right',
                cell: (h) => (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive-text"
                    onClick={() => remove.mutate(h.date)}
                  >
                    Remove
                  </Button>
                ),
              },
            ]}
          />
        </Panel>
      </div>
    </>
  );
}

export const HolidaysPage = () => (
  <RequirePermission perm="holiday.manage">
    <HolidaysContent />
  </RequirePermission>
);
