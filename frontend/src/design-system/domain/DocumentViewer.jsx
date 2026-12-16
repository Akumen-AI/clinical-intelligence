import PropTypes from 'prop-types';
import { useEffect, useRef, useState } from 'react';
import { ExternalLink, FileWarning, Maximize, Minus, Plus } from 'lucide-react';
import { cx } from '../cx';
import Spinner from '../primitives/Spinner';
import { Kbd } from '../primitives/Surface';

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

// How each field's box looks on the page. Paper stays light in both themes, so these use
// fixed colours that read on paper, paired with a distinct line style per state.
const BOX = {
  pending: 'border-2 border-dashed border-[#A15C07] bg-[rgb(253_176_34/0.12)]',
  selected: 'border-2 border-solid border-[#0B6E6B] bg-[rgb(11_110_107/0.14)] ring-4 ring-[rgb(11_110_107/0.18)]',
  confirmed: 'border-2 border-solid border-[#067647] bg-[rgb(6_118_71/0.08)]',
  rejected: 'border-2 border-solid border-[#B42318] bg-[repeating-linear-gradient(135deg,rgb(180_35_24/0.10)_0_6px,transparent_6px_12px)]',
};

const STATE_WORDS = { pending: 'to check', selected: 'selected', confirmed: 'confirmed', rejected: 'rejected' };

/**
 * A scanned page with every extracted field outlined where it was read from.
 * Boxes are buttons (keyboard reachable); choosing one selects that field. The selected box
 * scrolls into view. Zoom: fit to width, or fixed steps.
 */
export default function DocumentViewer({
  src, alt, loading = false, error = null, boxes = [], selectedId = null, onSelectBox, originalUrl, caption,
}) {
  const [zoom, setZoom] = useState('fit');
  const selectedRef = useRef(null);
  const reduceMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    selectedRef.current?.scrollIntoView?.({ block: 'center', inline: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
  }, [selectedId, src, reduceMotion]);

  const step = (dir) => setZoom((z) => {
    const current = z === 'fit' ? 1 : z;
    const i = ZOOMS.indexOf(current);
    return ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, (i < 0 ? 2 : i) + dir))];
  });

  return (
    <section aria-label="Source document" className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface-sunken">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border bg-surface px-3 text-label text-fg-secondary">
        <span className="min-w-0 flex-1 truncate">{caption}</span>
        <div role="group" aria-label="Zoom" className="flex shrink-0 items-center gap-1">
          <button type="button" onClick={() => step(-1)} aria-label="Zoom out" className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-surface hover:bg-surface-sunken">
            <Minus size={14} aria-hidden="true" />
          </button>
          <span className="w-12 text-center tabular-nums" aria-live="polite">{zoom === 'fit' ? 'Fit' : `${Math.round(zoom * 100)}%`}</span>
          <button type="button" onClick={() => step(1)} aria-label="Zoom in" className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-surface hover:bg-surface-sunken">
            <Plus size={14} aria-hidden="true" />
          </button>
          <button type="button" onClick={() => setZoom('fit')} aria-pressed={zoom === 'fit'} className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-surface px-2 hover:bg-surface-sunken">
            <Maximize size={14} aria-hidden="true" /> <span className="hidden xl:inline">Fit width</span><span className="sr-only xl:hidden">Fit width</span>
          </button>
          {originalUrl && (
            <a href={originalUrl} target="_blank" rel="noreferrer" className="ml-1 inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-accent hover:bg-surface-sunken">
              <span className="hidden lg:inline">Original file</span><span className="sr-only lg:hidden">Original file</span> <ExternalLink size={12} aria-hidden="true" />
            </a>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-6">
        {loading && (
          <div role="status" className="flex h-full items-center justify-center gap-2 text-fg-secondary"><Spinner /> Loading the page…</div>
        )}
        {!loading && error && (
          <div role="alert" className="flex h-full flex-col items-center justify-center gap-2 text-center text-fg-secondary">
            <FileWarning size={28} aria-hidden="true" />
            <p className="font-medium text-fg">The page image could not be shown.</p>
            <p className="max-w-sm text-label">{error}</p>
          </div>
        )}
        {!loading && !error && src && (
          <div
            className="relative mx-auto border border-border-strong bg-paper"
            style={zoom === 'fit' ? { width: '100%', maxWidth: 1100 } : { width: `${zoom * 800}px` }}
          >
            <img src={src} alt={alt} className="block h-auto w-full select-none" draggable={false} />
            {boxes.filter((b) => b.bbox).map((b) => {
              const state = b.id === selectedId ? 'selected' : b.state;
              return (
                <button
                  key={b.id}
                  ref={b.id === selectedId ? selectedRef : undefined}
                  type="button"
                  onClick={() => onSelectBox?.(b.id)}
                  aria-label={`${b.label}, ${STATE_WORDS[state] || b.state}`}
                  aria-pressed={b.id === selectedId}
                  className={cx('absolute rounded-sm transition-colors duration-fast focus-visible:outline-offset-4', BOX[state] || BOX.pending)}
                  style={{
                    left: `${b.bbox.x * 100}%`,
                    top: `${b.bbox.y * 100}%`,
                    width: `${b.bbox.width * 100}%`,
                    height: `${b.bbox.height * 100}%`,
                  }}
                />
              );
            })}
          </div>
        )}
      </div>
      <p className="flex h-8 shrink-0 items-center gap-3 overflow-hidden whitespace-nowrap border-t border-border bg-surface px-3 text-caption text-fg-tertiary">
        <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="inline-block h-3 w-4 rounded-sm border-2 border-dashed border-[#A15C07]" /> To check</span>
        <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="inline-block h-3 w-4 rounded-sm border-2 border-[#067647]" /> Confirmed</span>
        <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="inline-block h-3 w-4 rounded-sm border-2 border-[#B42318]" /> Rejected</span>
        <span className="ml-auto hidden items-center gap-1 2xl:inline-flex">Move between fields <Kbd>J</Kbd><Kbd>K</Kbd></span>
      </p>
    </section>
  );
}

DocumentViewer.propTypes = {
  src: PropTypes.string,
  alt: PropTypes.string.isRequired,
  loading: PropTypes.bool,
  error: PropTypes.node,
  boxes: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
    state: PropTypes.oneOf(['pending', 'confirmed', 'rejected']).isRequired,
    bbox: PropTypes.shape({ x: PropTypes.number, y: PropTypes.number, width: PropTypes.number, height: PropTypes.number }),
  })),
  selectedId: PropTypes.string,
  onSelectBox: PropTypes.func,
  originalUrl: PropTypes.string,
  caption: PropTypes.node,
};
