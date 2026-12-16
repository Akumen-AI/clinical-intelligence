import PropTypes from 'prop-types';
import { useEffect, useRef } from 'react';
import Spinner from '../primitives/Spinner';

/**
 * A rendered document page, optionally with one region outlined and scrolled into view.
 * Paper stays light in both themes. The region is focusable so keyboard users can scroll it.
 */
export default function DocumentPage({ src, alt, box, loading = false, error = null, maxHeight = '60vh' }) {
  const boxRef = useRef(null);
  useEffect(() => { boxRef.current?.scrollIntoView?.({ block: 'center' }); }, [src, box]);

  if (loading) return <p role="status" className="flex items-center gap-2 text-label text-fg-secondary"><Spinner size={14} /> Loading the page…</p>;
  if (error || !src) return <p className="text-label text-fg-secondary">{error || 'The page could not be shown. Open the original file instead.'}</p>;
  return (
    // Focusable so keyboard users can scroll the page (WCAG: scrollable regions need keyboard access).
    <div tabIndex={0} role="region" aria-label="Document page" style={{ maxHeight }} className="overflow-auto rounded-sm border border-border-strong bg-paper">
      <div className="relative">
        <img src={src} alt={alt} className="block h-auto w-full" />
        {box && (
          <div
            ref={boxRef}
            aria-hidden="true"
            className="absolute rounded-sm border-2 border-[#0B6E6B] bg-[rgb(11_110_107/0.14)] ring-4 ring-[rgb(11_110_107/0.18)]"
            style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.width * 100}%`, height: `${box.height * 100}%` }}
          />
        )}
      </div>
    </div>
  );
}

DocumentPage.propTypes = {
  src: PropTypes.string,
  alt: PropTypes.string.isRequired,
  box: PropTypes.shape({ x: PropTypes.number, y: PropTypes.number, width: PropTypes.number, height: PropTypes.number }),
  loading: PropTypes.bool,
  error: PropTypes.node,
  maxHeight: PropTypes.string,
};
