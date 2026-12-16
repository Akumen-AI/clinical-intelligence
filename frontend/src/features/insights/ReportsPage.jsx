import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Pencil, Sparkles, X } from 'lucide-react';
import { createReportSchedule, generateReport, runFilteredReport } from '../../api';
import {
  Button, ChartFrame, Field, Input, Notice, RankedBars, Select, Spinner, Textarea, TrendLine, useToast,
} from '../../design-system';
import { FILTER_LABELS, GROUPINGS, fillTimeSeries, filterChips } from './insightsData';
import ScheduleDialog from './ScheduleDialog';

const EXAMPLES = [
  'Patients with diabetes by department this year',
  'Patients on metformin grouped by month',
  'Admissions in Cardiology since 2026-01-01 by month',
];

const groupingLabel = (id) => (GROUPINGS.find(([key]) => key === (id || 'department')) || [null, 'Group'])[1];

const describe = (err, fallback) => {
  if (err?.response?.status === 429) return 'Too many reports in a minute. Wait a moment and try again.';
  const d = err?.response?.data?.detail;
  return typeof d === 'string' ? d : fallback;
};

/**
 * Ask for a report in plain language. What the system understood is shown as filters you can
 * remove or change; changes re-run the report directly, without the language model.
 */
export default function ReportsPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [question, setQuestion] = useState('');
  const [asked, setAsked] = useState('');
  const [report, setReport] = useState(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({});
  const [scheduling, setScheduling] = useState(false);
  const [scheduleError, setScheduleError] = useState(null);

  const generate = useMutation({ mutationFn: (q) => generateReport(q), onSuccess: (r) => { setReport(r); setEditing(false); } });
  const rerun = useMutation({
    mutationFn: ({ filters, groupBy }) => runFilteredReport(filters, groupBy),
    onSuccess: (r) => { setReport(r); setEditing(false); },
  });
  const saveSchedule = useMutation({
    mutationFn: (payload) => createReportSchedule(payload),
    onSuccess: (s) => {
      setScheduling(false);
      queryClient.invalidateQueries({ queryKey: ['reports', 'schedules'] });
      toast({ title: `“${s.title}” scheduled`, description: 'Find its files under Schedules.', tone: 'success' });
    },
    onError: (err) => setScheduleError(describe(err, 'The schedule could not be saved.')),
  });

  const ask = (q) => {
    const text = q.trim();
    if (!text) return;
    setAsked(text);
    generate.mutate(text);
  };
  const filters = report?.resolved_filters || {};
  const { group_by: groupBy, ...plain } = filters;
  const chips = filterChips(plain);
  const busy = generate.isPending || rerun.isPending;
  const error = generate.error || rerun.error;
  const data = report?.data || [];
  const timeSeries = report?.chart_type === 'line';
  // A time series keeps empty periods, so the axis shows real time and the table matches the chart.
  const chartData = timeSeries ? fillTimeSeries(data) : data;
  const scopeNote = /authori[sz]ed/i.test(report?.query_plan?.cohort || '') ? 'Only patients you have access to are counted.' : null;

  const run = (nextFilters, nextGroup) => rerun.mutate({ filters: nextFilters, groupBy: nextGroup });

  return (
    <div className="mx-auto flex w-full max-w-content flex-col gap-6 px-6 py-8 lg:px-8">
      <header className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-title-lg font-semibold">Reports</h1>
          <p className="text-body text-fg-secondary">Ask for figures in plain language. Counts are of distinct patients in verified documents.</p>
        </div>
        <Button as={Link} to="/insights/schedules" className="ml-auto" icon={<CalendarClock size={16} />}>Schedules</Button>
      </header>

      <form onSubmit={(e) => { e.preventDefault(); ask(question); }} className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
        <Field label="What would you like to know?">
          <Textarea rows={2} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="e.g. Patients with heart failure by department over the last quarter" />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-label text-fg-secondary">Try:</span>
          {EXAMPLES.map((ex) => (
            <button key={ex} type="button" onClick={() => { setQuestion(ex); ask(ex); }} className="rounded-sm border border-border px-2 py-1 text-label text-fg-secondary hover:border-border-strong hover:text-fg">
              {ex}
            </button>
          ))}
          <Button type="submit" variant="primary" className="ml-auto" icon={<Sparkles size={16} />} loading={generate.isPending} disabled={!question.trim()}>Build report</Button>
        </div>
      </form>

      {error && <Notice tone="critical" title="The report could not be built">{describe(error, 'Try rephrasing with a diagnosis, medication, department or dates.')}</Notice>}

      {report && (
        <section aria-labelledby="plan-heading" className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="plan-heading" className="text-body-lg font-semibold">What this report counts</h2>
            {asked && <span className="text-label text-fg-tertiary">from “{asked}”</span>}
            <Button size="sm" className="ml-auto" icon={<Pencil size={14} />} onClick={() => { setDraft(plain); setEditing((v) => !v); }} aria-expanded={editing}>
              Change filters
            </Button>
          </div>
          <ul aria-label="Filters" className="flex flex-wrap gap-2">
            {!chips.length && <li className="text-label text-fg-secondary">No filters: every record you can see.</li>}
            {chips.map((c) => (
              <li key={c.key} className="inline-flex items-center gap-1 rounded-sm border border-border-strong bg-canvas py-0.5 pl-2 pr-0.5 text-label">
                <span className="text-fg-secondary">{c.label}:</span> <span className="font-medium">{c.value}</span>
                <button
                  type="button"
                  aria-label={`Remove ${c.label} ${c.value}`}
                  disabled={busy}
                  onClick={() => { const next = { ...plain }; delete next[c.key]; run(next, groupBy); }}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-fg-tertiary hover:bg-surface-sunken hover:text-fg"
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Group by" className="w-48">
              <Select value={groupBy || 'department'} onChange={(e) => run(plain, e.target.value)} disabled={busy}>
                {GROUPINGS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </Select>
            </Field>
            {busy && <span role="status" className="mb-2 flex items-center gap-2 text-label text-fg-secondary"><Spinner size={14} /> Updating…</span>}
            {scopeNote && <span className="mb-2 text-label text-fg-tertiary">{scopeNote}</span>}
          </div>

          {editing && (
            <form onSubmit={(e) => { e.preventDefault(); run(draft, groupBy); }} className="grid grid-cols-1 gap-3 border-t border-border pt-3 sm:grid-cols-2 lg:grid-cols-3">
              {Object.entries(FILTER_LABELS).map(([key, label]) => (
                <Field key={key} label={label} optional>
                  <Input
                    type={key.startsWith('date_') ? 'date' : 'text'}
                    value={draft[key] || ''}
                    onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                    className={/code$/.test(key) ? 'font-mono' : undefined}
                  />
                </Field>
              ))}
              <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-3">
                <Button type="submit" variant="primary" loading={rerun.isPending}>Update report</Button>
                <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
              </div>
            </form>
          )}
        </section>
      )}

      {report && (
        <ChartFrame
          title={asked || 'Report'}
          description={timeSeries
            ? `${chartData.length} period${chartData.length === 1 ? '' : 's'} · grouped by ${groupingLabel(groupBy).toLowerCase()}`
            : `${data.length} group${data.length === 1 ? '' : 's'} · grouped by ${groupingLabel(groupBy).toLowerCase()}`}
          data={chartData}
          labelHeader={groupingLabel(groupBy)}
          valueLabel="Patients"
          empty="No records match these filters."
        >
          {timeSeries
            ? <TrendLine data={chartData} unit="patients" label={`${asked || 'Report'}: patients per period`} />
            : <RankedBars data={data} unit="patients" label={`${asked || 'Report'}: patients per group`} />}
        </ChartFrame>
      )}
      {report && (
        <div className="flex justify-end">
          <Button variant="primary" icon={<CalendarClock size={16} />} onClick={() => { setScheduleError(null); setScheduling(true); }}>Save as a schedule</Button>
        </div>
      )}

      <ScheduleDialog
        open={scheduling}
        onOpenChange={setScheduling}
        filters={filters}
        defaultTitle={asked}
        onSave={(payload) => saveSchedule.mutate(payload)}
        saving={saveSchedule.isPending}
        error={scheduleError}
      />
    </div>
  );
}
