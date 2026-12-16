import PropTypes from 'prop-types';
import { cx } from '../cx';

/** The only looping animation in the product: something is being processed. */
export default function Spinner({ size = 16, label, className }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={cx('animate-spin', className)}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

Spinner.propTypes = { size: PropTypes.number, label: PropTypes.string, className: PropTypes.string };
