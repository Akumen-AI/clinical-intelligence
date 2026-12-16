import PropTypes from 'prop-types';
import { cx } from '../cx';

const TONES = {
  neutral: 'bg-surface-sunken text-fg-secondary',
  accent: 'bg-accent-subtle text-accent',
  critical: 'bg-critical-subtle text-critical',
  caution: 'bg-caution-subtle text-caution',
  success: 'bg-success-subtle text-success',
  info: 'bg-info-subtle text-info',
};

/**
 * A short status label. Colour is never the only signal: pass an icon or say it in words.
 * `outline="dashed"` marks something unconfirmed (an extracted value nobody has verified).
 */
export default function Badge({ tone = 'neutral', icon, outline, className, children }) {
  return (
    <span
      className={cx(
        'inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-sm px-1.5 text-caption font-medium',
        TONES[tone],
        outline === 'dashed' && 'border border-dashed border-current',
        className,
      )}
    >
      {icon}
      {children}
    </span>
  );
}

Badge.propTypes = {
  tone: PropTypes.oneOf(Object.keys(TONES)),
  icon: PropTypes.node,
  outline: PropTypes.oneOf(['dashed']),
  className: PropTypes.string,
  children: PropTypes.node,
};
