import PropTypes from 'prop-types';
import { FileText } from 'lucide-react';

/** Opens where a value came from. Every value derived from a document carries one. */
export default function ProvenanceChip({ label = 'Source', description, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={description ? `${label}: ${description}` : label}
      className="inline-flex h-6 shrink-0 items-center gap-1 rounded-sm border border-border-strong bg-canvas px-1.5 text-caption text-fg-secondary transition-colors duration-fast hover:border-accent hover:text-accent"
    >
      <FileText size={12} aria-hidden="true" />
      {label}
    </button>
  );
}

ProvenanceChip.propTypes = { label: PropTypes.string, description: PropTypes.string, onClick: PropTypes.func.isRequired };
