import PropTypes from 'prop-types';
import { Link } from 'react-router-dom';
import { CheckCircle2, Lock, PanelLeftClose, PanelLeftOpen, RefreshCw } from 'lucide-react';
import { Badge, EmptyState, IconButton, Notice, Skeleton, cx } from '../../design-system';
import { formatDuration } from '../../utils/time';

const FILTERS = [
  ['all', 'All'],
  ['patient', 'Needs patient'],
  ['low', 'Low confidence'],
  ['mine', 'Mine'],
];

const matches = (doc, filter, userId) => {
  if (filter === 'patient') return doc.needsPatient;
  if (filter === 'low') return doc.minConfidence < 0.5;
  if (filter === 'mine') return doc.claimedBy === userId;
  return true;
};

/** The verification queue: documents, highest risk first (no patient), then oldest. */
export default function QueuePanel({
  summary, loading, error, onRetry, activeId, userId, filter, onFilter, now, collapsed = false, onToggle,
}) {
  const docs = summary?.documents || [];
  const counts = Object.fromEntries(FILTERS.map(([id]) => [id, docs.filter((d) => matches(d, id, userId)).length]));
  const shown = docs.filter((d) => matches(d, filter, userId));

  if (collapsed) {
    return (
      <aside aria-label="Verification queue (hidden)" className="flex w-12 shrink-0 flex-col items-center gap-2 border-r border-border bg-surface py-3">
        <h1 className="sr-only">Verify</h1>
        <IconButton label="Show the queue" icon={<PanelLeftOpen size={16} />} onClick={onToggle} aria-expanded={false} />
        {summary && <span className="text-caption font-semibold text-fg-secondary" aria-label={`${summary.total} documents in the queue`}>{summary.total}</span>}
      </aside>
    );
  }

  return (
    <aside aria-label="Verification queue" className="flex w-[280px] shrink-0 flex-col border-r border-border bg-surface">
      <div className="flex flex-col gap-3 border-b border-border p-4">
        <div className="flex items-center gap-2">
          <h1 className="text-title font-semibold">Verify</h1>
          <span className="text-label text-fg-secondary">{summary ? `${summary.total} document${summary.total === 1 ? '' : 's'}` : ''}</span>
          <IconButton className="ml-auto" size="sm" label="Refresh the queue" icon={<RefreshCw size={14} />} onClick={onRetry} />
          {onToggle && <IconButton size="sm" label="Hide the queue" icon={<PanelLeftClose size={14} />} onClick={onToggle} aria-expanded />}
        </div>
        <div role="group" aria-label="Filter the queue" className="flex flex-wrap gap-1.5">
          {FILTERS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => onFilter(id)}
              className={cx(
                'inline-flex h-7 items-center gap-1.5 rounded-sm border px-2 text-label transition-colors duration-fast',
                filter === id ? 'border-accent bg-accent-subtle font-semibold text-accent' : 'border-border-strong text-fg-secondary hover:text-fg',
              )}
            >
              {label}
              <span className="tabular-nums font-normal">{counts[id]}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {error && <Notice tone="critical" action={<button type="button" className="font-semibold underline" onClick={onRetry}>Retry</button>}>The queue could not be loaded.</Notice>}
        {loading && (
          <div className="flex flex-col gap-2 p-2">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 w-full" />)}
          </div>
        )}
        {!loading && !error && !shown.length && (
          <EmptyState icon={<CheckCircle2 size={28} />} title={docs.length ? 'Nothing in this filter' : 'Nothing to verify'}>
            {docs.length ? 'Choose another filter to see the rest of the queue.' : 'New documents appear here when a value needs a person to check it.'}
          </EmptyState>
        )}
        <ul className="flex flex-col gap-0.5">
          {shown.map((d) => {
            const active = d.documentId === activeId;
            const heldByOther = d.claimedBy && d.claimedBy !== userId;
            const wait = d.createdAt ? formatDuration(now - d.createdAt.getTime()) : '';
            return (
              <li key={d.documentId}>
                <Link
                  to={`/verify?documentId=${encodeURIComponent(d.documentId)}`}
                  aria-current={active ? 'page' : undefined}
                  className={cx(
                    'flex flex-col gap-1 rounded-md px-3 py-2.5 text-fg no-underline transition-colors duration-fast',
                    active ? 'bg-accent-subtle ring-1 ring-inset ring-accent' : 'hover:bg-surface-sunken',
                  )}
                >
                  <span className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate font-medium">{d.filename || 'Untitled document'}</span>
                    <span className="shrink-0 text-caption text-fg-tertiary">{wait}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5 text-label text-fg-secondary">
                    {d.fields} field{d.fields === 1 ? '' : 's'}
                    {d.needsPatient && <Badge tone="critical">Needs patient</Badge>}
                    {d.minConfidence < 0.5 && <Badge tone="caution">Low confidence</Badge>}
                    {heldByOther && <Badge icon={<Lock size={12} aria-hidden="true" />}>In review by someone else</Badge>}
                    {d.claimedBy === userId && <Badge tone="accent">Yours</Badge>}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </aside>
  );
}

QueuePanel.propTypes = {
  summary: PropTypes.shape({ total: PropTypes.number, documents: PropTypes.array }),
  loading: PropTypes.bool,
  error: PropTypes.bool,
  onRetry: PropTypes.func.isRequired,
  activeId: PropTypes.string,
  userId: PropTypes.string,
  filter: PropTypes.string.isRequired,
  onFilter: PropTypes.func.isRequired,
  now: PropTypes.number.isRequired,
  collapsed: PropTypes.bool,
  onToggle: PropTypes.func,
};
