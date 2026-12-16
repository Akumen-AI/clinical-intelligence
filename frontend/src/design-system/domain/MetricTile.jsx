import PropTypes from 'prop-types';
import { Link } from 'react-router-dom';
import { cx } from '../cx';
import { Skeleton } from '../primitives/Surface';

const NOTE_TONES = {
  neutral: 'text-fg-tertiary',
  accent: 'text-accent',
  critical: 'text-critical',
  caution: 'text-caution',
  success: 'text-success',
};

/**
 * One number and what it means. With `to`, the whole tile links to the list behind the number:
 * every figure on Home leads somewhere.
 */
export default function MetricTile({ label, value, unit, note, tone = 'neutral', to, loading = false, emphasis = false }) {
  const body = (
    <>
      <span className="text-label text-fg-secondary">{label}</span>
      {loading ? (
        <Skeleton className="my-1.5 h-6 w-16" />
      ) : (
        <span className="flex items-baseline gap-1.5">
          <span className="text-display font-semibold text-fg">{value ?? '—'}</span>
          {unit && <span className="text-body text-fg-secondary">{unit}</span>}
        </span>
      )}
      {note && <span className={cx('text-label', NOTE_TONES[tone])}>{note}</span>}
    </>
  );
  const className = cx(
    'flex min-h-28 flex-col gap-1 rounded-lg border bg-surface p-4 no-underline',
    emphasis ? 'border-accent' : 'border-border',
    to && 'transition-colors duration-fast hover:border-border-strong hover:bg-canvas',
  );
  return to ? <Link to={to} className={className}>{body}</Link> : <div className={className}>{body}</div>;
}

MetricTile.propTypes = {
  label: PropTypes.node.isRequired,
  value: PropTypes.node,
  unit: PropTypes.node,
  note: PropTypes.node,
  tone: PropTypes.oneOf(Object.keys(NOTE_TONES)),
  to: PropTypes.string,
  loading: PropTypes.bool,
  emphasis: PropTypes.bool,
};
