import PropTypes from 'prop-types';
import { Spinner, cx } from '../design-system';

/** Neutral loading state for a whole page; announced once to screen readers. */
export default function PageLoading({ fullScreen = false }) {
  return (
    <div
      role="status"
      className={cx('flex items-center justify-center gap-2 text-fg-secondary', fullScreen ? 'min-h-screen bg-canvas' : 'py-24')}
    >
      <Spinner />
      <span>Loading…</span>
    </div>
  );
}

PageLoading.propTypes = { fullScreen: PropTypes.bool };
