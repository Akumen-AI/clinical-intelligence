import PropTypes from 'prop-types';
import { useMemo, useState } from 'react';
import { CalendarClock } from 'lucide-react';
import { useTimeline } from '../../api/queries';
import { Badge, EmptyState, Notice, ProvenanceChip, Skeleton, cx } from '../../design-system';
import { parseServerDate } from '../../utils/time';
import { eventLabel, groupEventsByMonth } from './patientData';

/** Everything recorded for the patient, newest first, grouped by month and filterable by kind. */
export default function TimelineTab({ patientId, onSource }) {
  const timeline = useTimeline(patientId);
  const [kind, setKind] = useState('all');
  const events = useMemo(() => timeline.data?.events || [], [timeline.data]);
  const kinds = useMemo(() => [...new Set(events.map((e) => eventLabel(e.event_type)))].sort(), [events]);
  const shown = kind === 'all' ? events : events.filter((e) => eventLabel(e.event_type) === kind);
  const groups = groupEventsByMonth(shown);

  if (timeline.isLoading) return <div className="flex flex-col gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 w-full max-w-3xl" />)}</div>;
  if (timeline.isError) return <Notice tone="critical">The timeline could not be loaded.</Notice>;
  if (!events.length) {
    return (
      <EmptyState icon={<CalendarClock size={28} />} title="Nothing on the timeline yet">
        Events appear here once this patient&apos;s documents have been processed and verified.
      </EmptyState>
    );
  }

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div role="group" aria-label="Show events of kind" className="flex flex-wrap gap-1.5">
        {['all', ...kinds].map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={kind === k}
            onClick={() => setKind(k)}
            className={cx(
              'h-7 rounded-sm border px-2 text-label transition-colors duration-fast',
              kind === k ? 'border-accent bg-accent-subtle font-semibold text-accent' : 'border-border-strong text-fg-secondary hover:text-fg',
            )}
          >
            {k === 'all' ? `All (${events.length})` : k}
          </button>
        ))}
      </div>

      {groups.map((g) => (
        <section key={g.key} aria-labelledby={`month-${g.key}`}>
          <h2 id={`month-${g.key}`} className="mb-2 text-label font-semibold uppercase tracking-wide text-fg-tertiary">{g.title}</h2>
          <ol className="flex flex-col border-l-2 border-border pl-4">
            {g.events.map((e) => {
              const d = parseServerDate(e.event_date);
              return (
                <li key={e.event_id} className="relative flex items-start gap-3 py-2">
                  <span aria-hidden="true" className="absolute -left-[21px] top-3.5 h-2.5 w-2.5 rounded-full border-2 border-accent bg-surface" />
                  <span className="w-14 shrink-0 pt-0.5 text-label tabular-nums text-fg-secondary">
                    {d ? d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '—'}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-2">
                      <Badge>{eventLabel(e.event_type)}</Badge>
                      {e.verification_status === 'pending' && <Badge tone="caution">Not yet verified</Badge>}
                    </span>
                    <span className="text-body">{e.summary}</span>
                    <span className="truncate text-caption text-fg-tertiary">From {e.filename}</span>
                  </div>
                  {e.source_field_id
                    ? <ProvenanceChip description={`Source of ${e.summary}`} onClick={() => onSource({ fieldId: e.source_field_id, title: eventLabel(e.event_type) })} />
                    : <ProvenanceChip label="View" description={`View ${e.filename}`} onClick={() => onSource({ documentId: e.document_id, title: e.filename })} />}
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}

TimelineTab.propTypes = { patientId: PropTypes.string.isRequired, onSource: PropTypes.func.isRequired };
