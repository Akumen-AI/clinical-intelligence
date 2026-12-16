import PropTypes from 'prop-types';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { cx } from '../cx';

const STYLES = {
  info: ['border-info/40 bg-info-subtle text-info', Info],
  success: ['border-success/40 bg-success-subtle text-success', CheckCircle2],
  caution: ['border-caution/40 bg-caution-subtle text-caution', AlertTriangle],
  critical: ['border-critical/40 bg-critical-subtle text-critical', AlertCircle],
};

/**
 * An inline message inside a page: an error that blocks work, a caution, or a note.
 * Critical notices are announced immediately (role="alert"); others politely.
 */
export default function Notice({ tone = 'info', title, action, className, children }) {
  const [style, Icon] = STYLES[tone];
  return (
    <div
      role={tone === 'critical' ? 'alert' : 'status'}
      className={cx('flex items-start gap-3 rounded-md border px-3 py-2.5 text-body', style, className)}
    >
      <Icon size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="text-fg">{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

Notice.propTypes = {
  tone: PropTypes.oneOf(Object.keys(STYLES)),
  title: PropTypes.node,
  action: PropTypes.node,
  className: PropTypes.string,
  children: PropTypes.node,
};
