import PropTypes from 'prop-types';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '../../design-system';

/** Newer / Older paging for a log shown newest first. */
export default function Pager({ page, hasMore, onPage, busy }) {
  if (page === 0 && !hasMore) return null;
  return (
    <nav aria-label="Pages" className="flex items-center justify-end gap-2 border-t border-border px-4 py-2">
      <span className="mr-auto text-label text-fg-secondary">Page {page + 1}</span>
      <Button size="sm" variant="ghost" icon={<ChevronLeft size={14} />} disabled={page === 0 || busy} onClick={() => onPage(page - 1)}>Newer</Button>
      <Button size="sm" variant="ghost" disabled={!hasMore || busy} onClick={() => onPage(page + 1)}>
        Older <ChevronRight size={14} aria-hidden="true" />
      </Button>
    </nav>
  );
}
Pager.propTypes = { page: PropTypes.number.isRequired, hasMore: PropTypes.bool, onPage: PropTypes.func.isRequired, busy: PropTypes.bool };
