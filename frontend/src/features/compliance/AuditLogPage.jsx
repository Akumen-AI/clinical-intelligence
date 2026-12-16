import PropTypes from 'prop-types';
import { useEffect, useState } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { FileSearch, X } from 'lucide-react';
import { fetchAuditActions, fetchAuditActors, fetchAuditEvents } from '../../api';
import {
  Badge, Button, Card, DataTable, EmptyState, Field, Input, Notice, Select, Sheet,
} from '../../design-system';
import { formatDateTime } from '../../utils/time';
import { PAGE_SIZE, actorLabel, contextRows, dayRange, humanizeAction, pageOf } from './complianceData';
import Pager from './Pager';

const EMPTY = { actor: '', action: '', patient: '', from: '', to: '' };
const OUTCOME_TONE = { success: 'success', denied: 'critical', failure: 'critical', failed: 'critical', error: 'critical' };


function EventSheet({ event, onClose }) {
  const rows = event ? [
    ['When', formatDateTime(event.timestamp)],
    ['What happened', humanizeAction(event.action_type)],
    ['By', actorLabel(event.actor_email, event.actor_role)],
    ['Record', <span key="t" className="font-mono">{event.target_entity}</span>],
    ['Patient', event.patient_id ? <span key="p" className="font-mono">{event.patient_id}</span> : 'None'],
    ['Outcome', event.outcome ? humanizeAction(event.outcome) : 'Not recorded'],
    ['Reason or note', event.rationale || 'None'],
    ['Request ID', event.correlation_id ? <span key="c" className="font-mono">{event.correlation_id}</span> : 'None'],
  ] : [];
  const extra = contextRows(event?.context);
  return (
    <Sheet open={Boolean(event)} onOpenChange={(v) => { if (!v) onClose(); }} title="Audit event" description={event ? humanizeAction(event.action_type) : undefined} width={480}>
      {event && (
        <div className="flex flex-col gap-5">
          <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-2 text-body">
            {rows.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-label font-medium text-fg-secondary">{k}</dt>
                <dd className="break-words">{v}</dd>
              </div>
            ))}
          </dl>
          {extra.length > 0 && (
            <section aria-labelledby="ctx-h" className="flex flex-col gap-2">
              <h3 id="ctx-h" className="text-label font-semibold">Details recorded with the event</h3>
              <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-2 rounded-md border border-border bg-canvas p-3 text-label">
                {extra.map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="font-medium text-fg-secondary">{k}</dt>
                    <dd className="break-words font-mono">{v}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          <p className="text-caption text-fg-tertiary">Audit events can’t be edited or deleted.</p>
        </div>
      )}
    </Sheet>
  );
}
EventSheet.propTypes = { event: PropTypes.object, onClose: PropTypes.func.isRequired };

/** Everything done to patient data and every AI step, newest first. Read-only. */
export default function AuditLogPage() {
  // Filters and page live together: any change of filter starts again from the newest events.
  const [query, setQuery] = useState({ filters: EMPTY, page: 0 });
  const { filters, page } = query;
  const [patientDraft, setPatientDraft] = useState('');
  const [open, setOpen] = useState(null);
  const update = (next) => setQuery({ filters: next, page: 0 });
  const setPage = (n) => setQuery((q) => ({ ...q, page: n }));
  useEffect(() => {
    const t = setTimeout(() => {
      const value = patientDraft.trim();
      setQuery((q) => (q.filters.patient === value ? q : { filters: { ...q.filters, patient: value }, page: 0 }));
    }, 300);
    return () => clearTimeout(t);
  }, [patientDraft]);

  const actions = useQuery({ queryKey: ['audit', 'actions'], queryFn: () => fetchAuditActions() });
  const actors = useQuery({ queryKey: ['audit', 'actors'], queryFn: () => fetchAuditActors() });
  const params = {
    actor_user_id: filters.actor, action_type: filters.action, patient_id: filters.patient,
    ...dayRange(filters.from, filters.to), skip: page * PAGE_SIZE, limit: PAGE_SIZE + 1,
  };
  const events = useQuery({ queryKey: ['audit', 'events', params], queryFn: () => fetchAuditEvents(params), placeholderData: keepPreviousData });
  const { rows, hasMore } = pageOf(events.data);
  const set = (key) => (e) => update({ ...filters, [key]: e.target.value });
  const filtered = Object.values(filters).some(Boolean);
  const badRange = filters.from && filters.to && filters.from > filters.to;

  return (
    <div className="mx-auto flex w-full max-w-content flex-col gap-6 px-6 py-8 lg:px-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-title-lg font-semibold">Audit log</h1>
        <p className="text-body text-fg-secondary">Every action on patient data and every automated step, as it was recorded. The log can’t be changed.</p>
      </header>

      <form aria-label="Filter events" onSubmit={(e) => e.preventDefault()} className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-4">
        <Field label="Person" className="w-64">
          <Select value={filters.actor} onChange={set('actor')}>
            <option value="">Everyone</option>
            {(actors.data || []).map((a) => <option key={a.user_id} value={a.user_id}>{a.email || `Removed account ${String(a.user_id).slice(0, 8)}`}</option>)}
          </Select>
        </Field>
        <Field label="What happened" className="w-56">
          <Select value={filters.action} onChange={set('action')}>
            <option value="">Any action</option>
            {(actions.data || []).map((a) => <option key={a} value={a}>{humanizeAction(a)}</option>)}
          </Select>
        </Field>
        <Field label="Patient ID" className="w-56">
          <Input value={patientDraft} onChange={(e) => setPatientDraft(e.target.value)} className="font-mono" placeholder="Exact ID" />
        </Field>
        <Field label="From" className="w-40"><Input type="date" value={filters.from} onChange={set('from')} /></Field>
        <Field label="To" className="w-40" error={badRange ? 'Before the start' : undefined}><Input type="date" value={filters.to} onChange={set('to')} /></Field>
        {filtered && (
          <Button variant="ghost" icon={<X size={14} />} onClick={() => { update(EMPTY); setPatientDraft(''); }}>Clear filters</Button>
        )}
      </form>

      {events.isError && <Notice tone="critical" title="Events could not be loaded">Try again in a moment.</Notice>}
      <Card title="Events" flush>
        <DataTable
          caption="Audit events, newest first"
          rowKey={(e) => e.log_id}
          loading={events.isLoading}
          rows={rows}
          columns={[
            { key: 'timestamp', header: 'When', render: (e) => <span className="whitespace-nowrap tabular-nums">{formatDateTime(e.timestamp)}</span> },
            {
              key: 'action_type',
              header: 'What happened',
              render: (e) => (
                <button type="button" onClick={() => setOpen(e)} className="text-left font-medium text-accent hover:underline">
                  {humanizeAction(e.action_type)}
                </button>
              ),
            },
            { key: 'actor', header: 'By', render: (e) => <span className="text-fg-secondary">{actorLabel(e.actor_email, e.actor_role)}</span> },
            { key: 'target_entity', header: 'Record', render: (e) => <span className="block max-w-[16rem] truncate font-mono text-label" title={e.target_entity}>{e.target_entity}</span> },
            { key: 'outcome', header: 'Outcome', render: (e) => (e.outcome ? <Badge tone={OUTCOME_TONE[String(e.outcome).toLowerCase()] || 'neutral'}>{humanizeAction(e.outcome)}</Badge> : null) },
          ]}
          empty={<EmptyState icon={<FileSearch size={20} />} title={filtered ? 'No events match these filters' : 'No events recorded yet'} />}
        />
        <Pager page={page} hasMore={hasMore} onPage={setPage} busy={events.isFetching} />
      </Card>
      <EventSheet event={open} onClose={() => setOpen(null)} />
    </div>
  );
}
