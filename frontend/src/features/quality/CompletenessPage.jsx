import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchChecklists, fetchCompletenessOverview, setCompletenessEnabled } from '../../api';
import { useDashboardDepartments } from '../../api/queries';
import { useAuth } from '../../contexts/useAuth';
import {
  Badge, Card, ChartFrame, Checkbox, DataTable, EmptyState, Field, MetricTile, Notice, RankedBars, Select, Skeleton, useToast,
} from '../../design-system';
import { hasAccess } from '../../utils/rbac';
import { completenessSummary, documentedFrom } from './qualityData';

const detail = (err, fallback) => (typeof err?.response?.data?.detail === 'string' ? err.response.data.detail : fallback);

/**
 * Which checklist items are not yet documented, for the patients seen in a department.
 * Field labels only: this never names a condition (AC-3).
 */
export default function CompletenessPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const departments = useDashboardDepartments();
  const list = departments.data?.departments || [];
  const [chosen, setChosen] = useState(null);
  const department = chosen || list[0] || null;
  const [checklist, setChecklist] = useState('general');
  const checklists = useQuery({ queryKey: ['completeness', 'checklists'], queryFn: () => fetchChecklists(), staleTime: Infinity });
  const overview = useQuery({
    queryKey: ['completeness', 'overview', department, checklist],
    queryFn: () => fetchCompletenessOverview(department, checklist),
    enabled: Boolean(department),
  });
  const toggle = useMutation({
    mutationFn: (enabled) => setCompletenessEnabled(department, enabled),
    onSuccess: (res) => {
      toast({ title: res.enabled ? `Gap flagging is on for ${department}` : `Gap flagging is off for ${department}`, tone: 'success' });
      queryClient.invalidateQueries({ queryKey: ['completeness', 'overview', department] });
    },
    onError: (err) => toast({ title: 'The setting was not changed', description: detail(err, 'Try again in a moment.'), tone: 'critical' }),
  });

  const data = overview.data;
  const patients = data?.patients || [];
  const { complete, documentedShare } = completenessSummary(patients);
  const gaps = (data?.missing_by_field || []).map((g) => ({ label: g.label, count: g.count }));
  const canOpenPatients = hasAccess(user?.role, 'patients');
  const loading = overview.isLoading || departments.isLoading;

  if (!departments.isLoading && !list.length) {
    return (
      <div className="mx-auto flex w-full max-w-content flex-col gap-6 px-6 py-8 lg:px-8">
        <h1 className="text-title-lg font-semibold">Documentation completeness</h1>
        <Notice tone="info" title="No departments to show">Departments appear once visits are recorded. Department heads see the departments assigned to them.</Notice>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-content flex-col gap-6 px-6 py-8 lg:px-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-title-lg font-semibold">Documentation completeness</h1>
        <p className="text-body text-fg-secondary">Checklist items not yet documented for patients seen in a department. An item counts once the record holds it (allergies, medications, verified document values) or a clinician note addresses it, including “none” or “denies”. It lists what to record, never a clinical conclusion.</p>
      </header>

      <div className="flex flex-wrap items-end gap-4 rounded-lg border border-border bg-surface p-4">
        <Field label="Department" className="w-56">
          <Select value={department || ''} onChange={(e) => setChosen(e.target.value)} disabled={!list.length}>
            {list.map((d) => <option key={d} value={d}>{d}</option>)}
          </Select>
        </Field>
        <Field label="Checklist" className="w-56">
          <Select value={checklist} onChange={(e) => setChecklist(e.target.value)}>
            {(checklists.data || [{ id: 'general', label: 'General' }]).map((c) => (
              <option key={c.id} value={c.id}>{c.fields ? `${c.label} (${c.fields.length} items)` : c.label}</option>
            ))}
          </Select>
        </Field>
        {data && (
          <Checkbox
            className="mb-2 ml-auto"
            checked={data.enabled}
            disabled={toggle.isPending}
            onChange={(e) => toggle.mutate(e.target.checked)}
            label={`Flag gaps for ${department}`}
            description="When off, staff in this department see no gap prompts."
          />
        )}
      </div>

      {overview.isError && <Notice tone="critical" title="Gaps could not be loaded">{detail(overview.error, 'Try again in a moment.')}</Notice>}

      {data && !data.enabled ? (
        <Notice tone="info" title={`Gap flagging is off for ${department}`}>Turn it on above to see which checklist items are missing.</Notice>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <MetricTile label="Patients checked" value={data?.patients_checked ?? '—'} loading={loading} note={data?.truncated ? 'The first 200 patients' : undefined} />
            <MetricTile label="Fully documented" value={data ? complete : '—'} unit={data ? `of ${patients.length}` : undefined} loading={loading} />
            <MetricTile
              label="Checklist items documented"
              value={documentedShare == null ? '—' : `${Math.round(documentedShare * 100)}%`}
              loading={loading}
            />
          </div>

          {data ? (
            <ChartFrame
              title="Most often missing"
              description="Patients missing each checklist item"
              data={gaps}
              labelHeader="Checklist item"
              valueLabel="Patients"
              empty="Nothing is missing."
            >
              <RankedBars data={gaps} unit="patients" label="Patients missing each checklist item" />
            </ChartFrame>
          ) : loading && <Skeleton className="h-64 w-full" />}

          <Card title="Patients" flush>
            <DataTable
              caption={`Documentation gaps in ${department || 'the department'}, most gaps first`}
              rowKey={(p) => p.patient_id}
              loading={loading}
              rows={patients}
              columns={[
                {
                  key: 'name',
                  header: 'Patient',
                  sortable: true,
                  sortValue: (p) => (p.name || '').toLowerCase(),
                  render: (p) => (canOpenPatients
                    ? <Link to={`/patients/${encodeURIComponent(p.patient_id)}`} className="font-medium text-accent hover:underline">{p.name || 'Unnamed patient'}</Link>
                    : <span className="font-medium">{p.name || 'Unnamed patient'}</span>),
                },
                { key: 'mrn', header: 'MRN', render: (p) => (p.mrn ? <span className="font-mono">{p.mrn}</span> : <span className="text-fg-tertiary">—</span>) },
                {
                  key: 'documented',
                  header: 'Documented',
                  sortable: true,
                  sortValue: (p) => p.total_documented / (p.total_required || 1),
                  render: (p) => (
                    <span className="flex flex-col">
                      <span className="tabular-nums">{p.total_documented} of {p.total_required}</span>
                      {documentedFrom(p.documented_fields) && <span className="text-caption text-fg-tertiary">{documentedFrom(p.documented_fields)}</span>}
                    </span>
                  ),
                },
                {
                  key: 'missing',
                  header: 'Not yet documented',
                  render: (p) => (p.missing_fields.length
                    ? <span className="flex flex-wrap gap-1">{p.missing_fields.map((f) => <Badge key={f} outline="dashed">{f}</Badge>)}</span>
                    : <Badge tone="success">Complete</Badge>),
                },
              ]}
              empty={<EmptyState title="No patients seen in this department yet" />}
            />
          </Card>
        </>
      )}
    </div>
  );
}
