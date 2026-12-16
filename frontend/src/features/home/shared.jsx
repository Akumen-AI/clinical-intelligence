import PropTypes from 'prop-types';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2, ChevronRight, UserX } from 'lucide-react';
import { Badge, Card, EmptyState, MetricTile, Notice, Skeleton } from '../../design-system';
import { formatDuration } from '../../utils/time';
import { greeting } from './homeData';

export function TileGrid({ children }) {
  return <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">{children}</div>;
}

TileGrid.propTypes = { children: PropTypes.node };

/** Shown when a Home section's data could not be loaded; says what is missing, not why. */
export function LoadError({ what, onRetry }) {
  return (
    <Notice
      tone="critical"
      action={onRetry && <button type="button" onClick={onRetry} className="text-label font-semibold underline">Try again</button>}
    >
      {what} could not be loaded.
    </Notice>
  );
}

LoadError.propTypes = { what: PropTypes.string.isRequired, onRetry: PropTypes.func };

/** The verification queue as three tiles: how many, how many need identity first, how long the oldest has waited. */
export function QueueTiles({ summary, loading, readOnly = false }) {
  const waitMs = summary?.oldestWaitMs;
  const overTarget = waitMs != null && waitMs > 2 * 60 * 60 * 1000;
  return (
    <>
      <MetricTile
        label={readOnly ? 'Waiting for verification' : 'To verify'}
        value={summary?.total ?? 0}
        unit={summary?.total === 1 ? 'document' : 'documents'}
        note={readOnly ? 'View only: nurses verify' : 'Open the queue'}
        tone={readOnly ? 'neutral' : 'accent'}
        to="/verify"
        emphasis={!readOnly && summary?.total > 0}
        loading={loading}
      />
      <MetricTile
        label="Need a patient"
        value={summary?.needsPatient ?? 0}
        note={summary?.needsPatient ? 'Confirm identity before anything else' : 'Every document has a patient'}
        tone={summary?.needsPatient ? 'critical' : 'neutral'}
        to="/verify"
        loading={loading}
      />
      <MetricTile
        label="Oldest wait"
        value={waitMs != null ? formatDuration(waitMs) : '—'}
        note={waitMs == null ? 'Nothing waiting' : overTarget ? 'Longer than the 2 hour target' : 'Within the 2 hour target'}
        tone={waitMs == null ? 'neutral' : overTarget ? 'caution' : 'success'}
        to="/verify"
        loading={loading}
      />
    </>
  );
}

QueueTiles.propTypes = {
  summary: PropTypes.shape({ total: PropTypes.number, needsPatient: PropTypes.number, oldestWaitMs: PropTypes.number }),
  loading: PropTypes.bool,
  readOnly: PropTypes.bool,
};

const AttentionRow = ({ to, icon, title, detail, badge }) => (
  <li className="border-t border-border first:border-t-0">
    <Link to={to} className="flex min-h-row-comfortable items-center gap-3 px-4 py-2 text-fg no-underline hover:bg-canvas">
      <span className="shrink-0 text-fg-tertiary" aria-hidden="true">{icon}</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">{title}</span>
        <span className="truncate text-label text-fg-secondary">{detail}</span>
      </span>
      {badge}
      <ChevronRight size={16} className="shrink-0 text-fg-tertiary" aria-hidden="true" />
    </Link>
  </li>
);

AttentionRow.propTypes = {
  to: PropTypes.string.isRequired,
  icon: PropTypes.node,
  title: PropTypes.node.isRequired,
  detail: PropTypes.node,
  badge: PropTypes.node,
};

/**
 * Documents that need a person: no patient matched, or processing failed. Highest risk first.
 */
export function AttentionList({ summary, failedDocuments, loading }) {
  const needPatient = (summary?.documents || []).filter((d) => d.needsPatient);
  const failed = failedDocuments || [];
  const empty = !loading && !needPatient.length && !failed.length;
  return (
    <Card title="Needs attention" flush>
      {loading && (
        <div className="flex flex-col gap-3 p-4">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      )}
      {empty && (
        <EmptyState icon={<CheckCircle2 size={28} />} title="Nothing needs attention">
          Every document has a patient and nothing failed to process.
        </EmptyState>
      )}
      {!loading && !empty && (
        <ul>
          {needPatient.slice(0, 6).map((d) => (
            <AttentionRow
              key={d.documentId}
              to={`/verify?documentId=${encodeURIComponent(d.documentId)}`}
              icon={<UserX size={18} />}
              title={d.filename || 'Untitled document'}
              detail={`No patient matched · ${d.fields} field${d.fields === 1 ? '' : 's'} to check`}
              badge={<Badge tone="critical">Needs patient</Badge>}
            />
          ))}
          {failed.slice(0, 6).map((d) => (
            <AttentionRow
              key={d.document_id}
              to="/documents"
              icon={<AlertCircle size={18} />}
              title={d.filename || 'Untitled document'}
              detail={d.rejection_reason || 'Could not be processed · retry or rescan'}
              badge={<Badge tone="caution">Failed</Badge>}
            />
          ))}
        </ul>
      )}
    </Card>
  );
}

AttentionList.propTypes = {
  summary: PropTypes.shape({ documents: PropTypes.array }),
  failedDocuments: PropTypes.array,
  loading: PropTypes.bool,
};

/** Greeting and a one-line summary of what needs the user now. */
export function HomeHeader({ subtitle }) {
  return (
    <header className="flex flex-col gap-1">
      <h1 className="text-display font-semibold">{greeting()}</h1>
      {subtitle && <p className="text-body-lg text-fg-secondary">{subtitle}</p>}
    </header>
  );
}

HomeHeader.propTypes = { subtitle: PropTypes.node };
