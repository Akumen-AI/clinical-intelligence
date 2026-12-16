import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { exportDashboard, fetchDashboard } from '../../api';
import { useDashboardDepartments } from '../../api/queries';
import {
  Button, ChartFrame, Field, Input, Menu, MetricTile, Notice, RankedBars, Select, Skeleton, TrendLine, useToast,
} from '../../design-system';
import { formatMetric } from '../home/homeData';
import { RANGE_PRESETS, bucketVisits, rangeFor } from './insightsData';
import { saveBlob } from '../../utils/download';

const TILE_KEYS = ['admissions', 'occupancy', 'readmission_rate', 'average_stay'];
// Bed numbers aren't configured yet; the server assumes 200 beds hospital-wide and 50 per department.
const occupancyNote = (department) => `In hospital at the end of the period, out of an assumed ${department ? 50 : 200} beds`;
const TILE_NOTES = {
  readmission_rate: 'Readmitted within 30 days of discharge',
  average_stay: 'From admission to discharge',
  admissions: 'Visits in the period',
};

/**
 * Operational figures for the hospital or one department, over a period.
 * Department heads see only their own departments; the hospital-wide view is for admins.
 */
export default function DashboardsPage() {
  const { toast } = useToast();
  const depts = useDashboardDepartments();
  const canViewAll = Boolean(depts.data?.can_view_all);
  const list = useMemo(() => depts.data?.departments || [], [depts.data]);
  const [department, setDepartment] = useState('');
  const [preset, setPreset] = useState('30d');
  const [custom, setCustom] = useState(rangeFor('30d'));
  const range = preset === 'custom' ? custom : rangeFor(preset);

  useEffect(() => {
    if (depts.data && !canViewAll && !department && list.length) setDepartment(list[0]);
  }, [depts.data, canViewAll, department, list]);

  const ready = depts.isSuccess && (canViewAll || Boolean(department));
  const validRange = range.start && range.end && range.start <= range.end;
  const dash = useQuery({
    queryKey: ['dashboards', department || 'hospital', range.start, range.end],
    queryFn: () => fetchDashboard({ department, start: range.start, end: range.end }),
    enabled: ready && Boolean(validRange),
  });
  const metrics = Object.fromEntries((dash.data?.metrics || []).map((m) => [m.key, m]));
  const trend = useMemo(() => bucketVisits(metrics.admissions?.chart || [], range.start, range.end), [metrics.admissions, range.start, range.end]);
  const diagnoses = (metrics.disease_distribution?.chart || []).map((r) => ({ label: r.name ?? r.label, count: r.count ?? r.value ?? 0 }));
  const scope = department || 'Whole hospital';

  const download = async (format) => {
    try {
      const blob = await exportDashboard({ format, department, start: range.start, end: range.end });
      saveBlob(blob, `dashboard-${(department || 'hospital').toLowerCase().replace(/\s+/g, '-')}-${range.start}-to-${range.end}.${format}`);
    } catch {
      toast({ title: 'The export could not be created', tone: 'critical' });
    }
  };

  if (depts.isSuccess && !canViewAll && !list.length) {
    return (
      <div className="mx-auto max-w-prose px-6 py-12">
        <Notice tone="info" title="No departments assigned">Ask a hospital administrator to give you access to your department.</Notice>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-content flex-col gap-6 px-6 py-8 lg:px-8">
      <header className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-title-lg font-semibold">Dashboards</h1>
          <p className="text-body text-fg-secondary">{scope}, {range.start} to {range.end}. Figures come from verified documents only.</p>
        </div>
        <Menu
          label="Export"
          trigger={<Button className="ml-auto" icon={<Download size={16} />} disabled={!dash.isSuccess}>Export</Button>}
          items={[
            { label: 'PDF', onSelect: () => download('pdf') },
            { label: 'Excel (.xlsx)', onSelect: () => download('xlsx') },
            { label: 'CSV', onSelect: () => download('csv') },
          ]}
        />
      </header>

      <div className="flex flex-wrap items-end gap-3">
        <Field label="Department" className="w-56">
          <Select value={department} onChange={(e) => setDepartment(e.target.value)} disabled={!depts.isSuccess}>
            {canViewAll && <option value="">Whole hospital</option>}
            {list.map((d) => <option key={d} value={d}>{d}</option>)}
          </Select>
        </Field>
        <Field label="Period" className="w-48">
          <Select value={preset} onChange={(e) => setPreset(e.target.value)}>
            {RANGE_PRESETS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            <option value="custom">Custom dates</option>
          </Select>
        </Field>
        {preset === 'custom' && (
          <>
            <Field label="From" className="w-44"><Input type="date" value={custom.start} max={custom.end} onChange={(e) => setCustom({ ...custom, start: e.target.value })} /></Field>
            <Field label="To" className="w-44" error={!validRange ? 'Must be after the start date' : undefined}>
              <Input type="date" value={custom.end} min={custom.start} onChange={(e) => setCustom({ ...custom, end: e.target.value })} />
            </Field>
          </>
        )}
      </div>

      {dash.isError && <Notice tone="critical" action={<button type="button" className="font-semibold underline" onClick={() => dash.refetch()}>Retry</button>}>The figures could not be loaded.</Notice>}

      <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
        {TILE_KEYS.map((key) => {
          const m = metrics[key];
          const unavailable = m && m.available === false;
          return (
            <MetricTile
              key={key}
              label={m?.label || ' '}
              value={unavailable ? 'Not available' : formatMetric(m?.value, m?.unit)}
              unit={unavailable ? null : m?.unit}
              note={unavailable ? m.note : key === 'occupancy' ? occupancyNote(department) : TILE_NOTES[key]}
              tone={unavailable ? 'caution' : 'neutral'}
              loading={!dash.isSuccess && !dash.isError}
            />
          );
        })}
      </div>

      {!dash.isSuccess ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2"><Skeleton className="h-72 w-full" /><Skeleton className="h-72 w-full" /></div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <ChartFrame
            title="Admissions over time"
            description={`Visits per ${trend.period}`}
            data={trend.data.some((d) => d.count) ? trend.data : []}
            labelHeader={trend.period === 'month' ? 'Month' : 'Day'}
            valueLabel="Visits"
            empty="No admissions in this period."
          >
            <TrendLine data={trend.data} unit="visits" label={`Admissions per ${trend.period}, ${scope}, ${range.start} to ${range.end}`} />
          </ChartFrame>
          <ChartFrame
            title="Patients by recorded diagnosis"
            description="Distinct patients with each diagnosis in their verified documents"
            data={diagnoses}
            labelHeader="Diagnosis"
            valueLabel="Patients"
            empty="No diagnoses recorded in this period."
          >
            <RankedBars data={diagnoses} unit="patients" label={`Patients by recorded diagnosis, ${scope}`} />
          </ChartFrame>
        </div>
      )}
    </div>
  );
}
