import { useCallback, useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { CalendarClock, Play, Pause, Trash2, Download, AlertTriangle } from 'lucide-react';
import {
  fetchReportSchedules, createReportSchedule, updateReportSchedule, deleteReportSchedule,
  runReportScheduleNow, fetchReportRuns, reportRunFileUrl,
} from '../api';

// Cron presets (UTC). The API accepts any 5-field cron that runs at most hourly.
const PRESETS = [
  { label: 'Every day at 07:00 UTC', cron: '0 7 * * *' },
  { label: 'Every Monday at 07:00 UTC', cron: '0 7 * * 1' },
  { label: 'First day of the month, 07:00 UTC', cron: '0 7 1 * *' },
];

const when = (iso) => (iso ? new Date(`${iso}${iso.endsWith('Z') ? '' : 'Z'}`).toLocaleString() : '—');
const errorText = (err, fallback) => {
  const d = err?.response?.data?.detail;
  if (typeof d === 'string') return d;
  if (Array.isArray(d)) return d.map((e) => e.msg).join('; ');
  return fallback;
};

export default function ReportSchedules({ filters, defaultTitle }) {
  const [schedules, setSchedules] = useState([]);
  const [runs, setRuns] = useState([]);
  const [title, setTitle] = useState(defaultTitle || '');
  const [cron, setCron] = useState(PRESETS[1].cron);
  const [format, setFormat] = useState('xlsx');
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const [s, r] = await Promise.all([fetchReportSchedules(), fetchReportRuns()]);
      setSchedules(s);
      setRuns(r);
    } catch (err) {
      setError(errorText(err, 'Could not load schedules'));
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (defaultTitle) setTitle(defaultTitle); }, [defaultTitle]);

  const act = async (fn, fallback) => {
    setError(null);
    try {
      await fn();
      await load();
    } catch (err) {
      setError(errorText(err, fallback));
    }
  };

  const create = (e) => {
    e.preventDefault();
    act(() => createReportSchedule({ title: title || 'Scheduled report', filters: filters || {}, schedule: cron, output_format: format }),
      'Could not create the schedule');
  };

  return (
    <section className="bg-surface-container rounded-xl border border-outline-variant/20 p-6 shadow-sm mt-6" aria-label="Scheduled reports">
      <h2 className="text-title-md font-title-md text-on-surface mb-1 flex items-center gap-2">
        <CalendarClock size={18} /> Scheduled reports
      </h2>
      <p className="text-sm text-on-surface-variant mb-4">
        Schedules always run with your current access, so recipients only ever see what you can see.
      </p>
      {error && (
        <div role="alert" className="mb-4 p-3 rounded-lg bg-error-container/20 border border-error/30 text-error text-sm flex gap-2">
          <AlertTriangle size={16} /> {error}
        </div>
      )}

      {filters && (
        <form onSubmit={create} className="flex flex-wrap gap-3 mb-6">
          <input aria-label="Schedule title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title"
            className="flex-1 min-w-[12rem] bg-surface-container-high border border-outline-variant/40 rounded-lg px-3 py-2 text-on-surface" />
          <select aria-label="Schedule frequency" value={cron} onChange={(e) => setCron(e.target.value)}
            className="bg-surface-container-high border border-outline-variant/40 rounded-lg px-3 py-2 text-on-surface">
            {PRESETS.map((p) => <option key={p.cron} value={p.cron}>{p.label}</option>)}
          </select>
          <select aria-label="Schedule format" value={format} onChange={(e) => setFormat(e.target.value)}
            className="bg-surface-container-high border border-outline-variant/40 rounded-lg px-3 py-2 text-on-surface">
            <option value="xlsx">Excel</option>
            <option value="csv">CSV</option>
            <option value="pdf">PDF</option>
          </select>
          <button type="submit" className="px-4 py-2 bg-primary text-white rounded-lg font-semibold">Schedule this report</button>
        </form>
      )}

      {schedules.length === 0 ? (
        <p className="text-sm text-on-surface-variant">No scheduled reports yet.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {schedules.map((s) => {
            const recent = runs.filter((r) => r.schedule_id === s.id).slice(0, 3);
            return (
              <li key={s.id} className="p-4 rounded-lg border border-outline-variant/20 bg-surface-container-high">
                <div className="flex flex-wrap justify-between gap-2">
                  <div>
                    <div className="font-semibold text-on-surface">{s.title}</div>
                    <div className="text-xs text-on-surface-variant">
                      {s.schedule} · {s.output_format.toUpperCase()} · {s.is_active ? `next ${when(s.next_run_at)}` : 'paused'}
                    </div>
                    {s.failure_state && <div className="text-xs text-error mt-1">Last run failed: {s.failure_state}</div>}
                  </div>
                  <div className="flex gap-2">
                    <button type="button" title="Run now" aria-label={`Run ${s.title} now`} className="p-2 rounded hover:bg-primary/10"
                      onClick={() => act(() => runReportScheduleNow(s.id), 'Could not run the report')}><Play size={16} /></button>
                    <button type="button" title={s.is_active ? 'Pause' : 'Resume'} aria-label={`${s.is_active ? 'Pause' : 'Resume'} ${s.title}`}
                      className="p-2 rounded hover:bg-primary/10"
                      onClick={() => act(() => updateReportSchedule(s.id, { is_active: !s.is_active }), 'Could not update')}>
                      <Pause size={16} />
                    </button>
                    <button type="button" title="Delete" aria-label={`Delete ${s.title}`} className="p-2 rounded hover:bg-error/10"
                      onClick={() => act(() => deleteReportSchedule(s.id), 'Could not delete')}><Trash2 size={16} /></button>
                  </div>
                </div>
                {recent.length > 0 && (
                  <ul className="mt-3 text-xs text-on-surface-variant flex flex-col gap-1">
                    {recent.map((r) => (
                      <li key={r.id} className="flex items-center gap-2">
                        <span>{when(r.created_at)}</span>
                        <span className={r.status === 'success' ? 'text-emerald-500' : 'text-error'}>{r.status}</span>
                        {r.status === 'success' ? (
                          <a href={reportRunFileUrl(r.id)} className="inline-flex items-center gap-1 text-primary" download>
                            <Download size={12} /> {r.row_count} rows
                          </a>
                        ) : <span>{r.error}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

ReportSchedules.propTypes = {
  filters: PropTypes.object,
  defaultTitle: PropTypes.string,
};
