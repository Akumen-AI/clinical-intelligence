import PropTypes from 'prop-types';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Download, Pause, Play, Trash2 } from 'lucide-react';
import {
  deleteReportSchedule, fetchReportRuns, fetchReportSchedules, reportRunFileUrl, runReportScheduleNow, updateReportSchedule,
} from '../../api';
import { Badge, Button, Card, Dialog, EmptyState, Notice, Skeleton, useToast } from '../../design-system';
import { formatDateTime } from '../../utils/time';
import { describeCron, filterChips } from './insightsData';

const RUN_TONE = { success: 'success', completed: 'success', failed: 'critical', running: 'info', queued: 'neutral' };

function Runs({ scheduleId }) {
  const runs = useQuery({ queryKey: ['reports', 'runs', scheduleId], queryFn: () => fetchReportRuns(scheduleId), refetchInterval: 15_000 });
  if (runs.isLoading) return <Skeleton className="h-10 w-full" />;
  if (runs.isError) return <p className="text-label text-fg-secondary">Past runs could not be loaded.</p>;
  const list = (runs.data || []).slice(0, 5);
  if (!list.length) return <p className="text-label text-fg-secondary">No runs yet.</p>;
  return (
    <ul aria-label="Recent runs" className="flex flex-col divide-y divide-border">
      {list.map((r) => {
        const ok = ['success', 'completed'].includes(String(r.status).toLowerCase());
        return (
          <li key={r.id} className="flex items-center gap-3 py-1.5 text-label">
            <span className="w-44 shrink-0 text-fg-secondary">{formatDateTime(r.created_at)}</span>
            <Badge tone={RUN_TONE[String(r.status).toLowerCase()] || 'neutral'}>{ok ? 'Ready' : String(r.status).toLowerCase() === 'failed' ? 'Failed' : r.status}</Badge>
            <span className="min-w-0 flex-1 truncate text-fg-secondary">{r.error || (r.row_count != null ? `${r.row_count} rows` : '')}</span>
            {ok && (
              <a href={reportRunFileUrl(r.id)} className="inline-flex items-center gap-1 font-medium text-accent" download>
                <Download size={12} aria-hidden="true" /> {String(r.output_format).toUpperCase()}
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}
Runs.propTypes = { scheduleId: PropTypes.string.isRequired };

/** Your scheduled reports: when they run, their latest files, and controls to run, pause or delete. */
export default function SchedulesPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const schedules = useQuery({ queryKey: ['reports', 'schedules'], queryFn: fetchReportSchedules });
  const [deleting, setDeleting] = useState(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['reports'] });
  const fail = (title) => (err) => toast({ title, description: typeof err?.response?.data?.detail === 'string' ? err.response.data.detail : undefined, tone: 'critical' });

  const runNow = useMutation({ mutationFn: (s) => runReportScheduleNow(s.id), onSuccess: (_, s) => { toast({ title: `“${s.title}” is running`, description: 'The file appears below when it is ready.' }); refresh(); }, onError: fail('Could not start the run') });
  const toggle = useMutation({ mutationFn: (s) => updateReportSchedule(s.id, { is_active: !s.is_active }), onSuccess: (_, s) => { toast({ title: s.is_active ? `“${s.title}” paused` : `“${s.title}” resumed` }); refresh(); }, onError: fail('Could not change the schedule') });
  const remove = useMutation({ mutationFn: (s) => deleteReportSchedule(s.id), onSuccess: (_, s) => { setDeleting(null); toast({ title: `“${s.title}” deleted` }); refresh(); }, onError: fail('Could not delete the schedule') });

  const list = schedules.data || [];
  return (
    <div className="mx-auto flex w-full max-w-content flex-col gap-6 px-6 py-8 lg:px-8">
      <header className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-title-lg font-semibold">Scheduled reports</h1>
          <p className="text-body text-fg-secondary">Reports that run on their own and leave a file here. Only you can see your schedules.</p>
        </div>
        <Button as={Link} to="/insights/reports" variant="primary" className="ml-auto">New report</Button>
      </header>

      {schedules.isError && <Notice tone="critical">Schedules could not be loaded.</Notice>}
      {schedules.isLoading && <Skeleton className="h-32 w-full" />}
      {schedules.isSuccess && !list.length && (
        <EmptyState icon={<CalendarClock size={28} />} title="No scheduled reports" action={<Button as={Link} to="/insights/reports" variant="primary">Build a report</Button>}>
          Build a report, then choose “Save as a schedule”.
        </EmptyState>
      )}

      {list.map((s) => {
        const chips = filterChips(s.filters);
        return (
          <Card
            key={s.id}
            title={s.title}
            headingLevel={2}
            actions={(
              <>
                <Button size="sm" icon={<Play size={14} />} loading={runNow.isPending && runNow.variables?.id === s.id} onClick={() => runNow.mutate(s)}>Run now</Button>
                <Button size="sm" icon={s.is_active ? <Pause size={14} /> : <Play size={14} />} onClick={() => toggle.mutate(s)}>{s.is_active ? 'Pause' : 'Resume'}</Button>
                <Button size="sm" variant="danger" icon={<Trash2 size={14} />} onClick={() => setDeleting(s)} aria-label={`Delete ${s.title}`}>Delete</Button>
              </>
            )}
          >
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-body">
                <span>{describeCron(s.schedule)}</span>
                <span className="text-fg-secondary">{String(s.output_format).toUpperCase()}</span>
                {s.is_active ? <Badge tone="success">Active</Badge> : <Badge>Paused</Badge>}
                {s.failure_state && <Badge tone="critical">Last run failed</Badge>}
                {s.is_active && s.next_run_at && <span className="text-label text-fg-secondary">Next run {formatDateTime(s.next_run_at)}</span>}
              </div>
              {s.failure_state && <Notice tone="critical">{s.failure_state}</Notice>}
              <p className="text-label text-fg-secondary">
                {chips.length ? chips.map((c) => `${c.label}: ${c.value}`).join(' · ') : 'No filters'}
                {s.filters?.group_by ? ` · grouped by ${s.filters.group_by.replace('_', ' ')}` : ''}
              </p>
              <Runs scheduleId={s.id} />
            </div>
          </Card>
        );
      })}

      <Dialog
        open={Boolean(deleting)}
        onOpenChange={(o) => { if (!o) setDeleting(null); }}
        title={`Delete “${deleting?.title}”?`}
        description="It stops running, and the files from its past runs are deleted too. Download any you need first. The audit log keeps a record that it existed."
        footer={(
          <>
            <Button onClick={() => setDeleting(null)}>Keep it</Button>
            <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate(deleting)}>Delete schedule</Button>
          </>
        )}
      />
    </div>
  );
}
