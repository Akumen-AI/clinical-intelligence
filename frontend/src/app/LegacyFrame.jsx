import PropTypes from 'prop-types';

/**
 * TRANSITIONAL: pre-redesign pages were built for a dark background and are unreadable on the
 * new light canvas. They render inside this frame until each is rebuilt; delete at cutover.
 */
export default function LegacyFrame({ children }) {
  return (
    <div data-legacy-page style={{ background: '#0B0F19', color: '#F8FAFC', minHeight: '100%' }}>
      {children}
    </div>
  );
}

LegacyFrame.propTypes = { children: PropTypes.node };
