import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchBedNumbers, saveBedNumbers } from '../../api';
import { useDashboardDepartments } from '../../api/queries';
import { Button, Card, Field, Input, Notice, Skeleton, useToast } from '../../design-system';
import { parseBeds } from './beds';

const detail = (err, fallback) => (typeof err?.response?.data?.detail === 'string' ? err.response.data.detail : fallback);

/** Staffed beds for occupancy: a hospital total and a number per department. */
export default function BedNumbers() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const beds = useQuery({ queryKey: ['dashboards', 'beds'], queryFn: () => fetchBedNumbers() });
  const known = useDashboardDepartments().data?.departments;
  const departments = useMemo(
    () => [...new Set([...(known || []), ...Object.keys(beds.data?.departments || {})])].sort(),
    [known, beds.data],
  );
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (beds.data && !form) {
      setForm({
        hospital: beds.data.hospital ?? '',
        departments: Object.fromEntries(Object.entries(beds.data.departments || {}).map(([k, v]) => [k, String(v)])),
      });
    }
  }, [beds.data, form]);

  if (beds.isLoading || !form) return <Card title="Bed numbers"><Skeleton className="h-32 w-full" /></Card>;

  const hospital = parseBeds(form.hospital);
  const perDept = Object.fromEntries(departments.map((d) => [d, parseBeds(form.departments[d])]));
  const valid = hospital.ok && Object.values(perDept).every((p) => p.ok);
  const deptSum = Object.values(perDept).reduce((a, p) => a + (p.value || 0), 0);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const saved = await saveBedNumbers({
        hospital: hospital.value,
        departments: Object.fromEntries(Object.entries(perDept).filter(([, p]) => p.value != null).map(([d, p]) => [d, p.value])),
      });
      queryClient.setQueryData(['dashboards', 'beds'], saved);
      queryClient.invalidateQueries({ queryKey: ['dashboards'] }); // every occupancy figure, Home and Insights
      toast({ title: 'Bed numbers saved', description: 'Occupancy now uses them.', tone: 'success' });
    } catch (err) {
      setError(detail(err, 'The bed numbers were not saved.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title="Bed numbers">
      <form onSubmit={(e) => { e.preventDefault(); if (valid) save(); }} className="flex flex-col gap-4">
        <p className="text-body text-fg-secondary">
          Staffed beds, used to work out occupancy. Where a number is missing, occupancy shows as not available rather than guessed.
        </p>
        <Field
          label="Whole hospital"
          optional
          className="max-w-xs"
          hint={deptSum ? `Leave empty to use the departments’ total (${deptSum}).` : 'Leave empty to use the departments’ total.'}
          error={hospital.ok ? undefined : 'A whole number from 1 to 100000'}
        >
          <Input inputMode="numeric" value={form.hospital} onChange={(e) => setForm({ ...form, hospital: e.target.value })} />
        </Field>
        {departments.length > 0 && (
          <fieldset className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <legend className="mb-2 text-label font-medium">By department</legend>
            {departments.map((d) => (
              <Field key={d} label={d} optional error={perDept[d].ok ? undefined : 'A whole number from 1 to 100000'}>
                <Input
                  inputMode="numeric"
                  value={form.departments[d] ?? ''}
                  onChange={(e) => setForm({ ...form, departments: { ...form.departments, [d]: e.target.value } })}
                />
              </Field>
            ))}
          </fieldset>
        )}
        {error && <Notice tone="critical" title="Not saved">{error}</Notice>}
        <div><Button type="submit" variant="primary" loading={saving} disabled={!valid}>Save bed numbers</Button></div>
      </form>
    </Card>
  );
}
