import PropTypes from 'prop-types';
import { forwardRef } from 'react';
import { MapPinOff } from 'lucide-react';
import { Badge, ConfidenceBand, Spinner, cx } from '../../design-system';
import { GROUPS, confidenceBand, fieldMeta, summarize } from './fields';
import { decisionStatus } from './decisionStatus';

/**
 * The fields of one document, grouped, as a single-select listbox. Focus stays on the list;
 * the selected row is announced through aria-activedescendant, and keyboard shortcuts are
 * handled by the parent's onKeyDown so they only act while the list has focus.
 */
const FieldList = forwardRef(function FieldList(
  { items, decisions, selectedId, onSelect, onKeyDown, threshold, boxes }, ref,
) {
  const grouped = GROUPS.map(([id, title]) => ({
    id, title, items: items.filter((it) => fieldMeta(it.field_name).group === id),
  })).filter((g) => g.items.length);

  return (
    <div
      ref={ref}
      role="listbox"
      tabIndex={0}
      aria-label="Fields to verify"
      aria-activedescendant={selectedId ? `field-${selectedId}` : undefined}
      onKeyDown={onKeyDown}
      className="flex flex-col gap-1 rounded-md p-2 focus-visible:outline-offset-[-2px]"
    >
      {grouped.map((group) => (
        <div key={group.id} role="group" aria-labelledby={`group-${group.id}`} className="flex flex-col gap-0.5">
          <div id={`group-${group.id}`} className="px-2 pb-1 pt-3 text-caption font-semibold uppercase tracking-wide text-fg-tertiary">
            {group.title}
          </div>
          {group.items.map((item) => {
            const meta = fieldMeta(item.field_name);
            const selected = item.id === selectedId;
            const status = decisionStatus(decisions[item.id]);
            const lines = summarize(item.extracted_value, meta, selected ? 8 : 2);
            return (
              <div
                key={item.id}
                id={`field-${item.id}`}
                role="option"
                aria-selected={selected}
                onClick={() => onSelect(item.id)}
                className={cx(
                  'flex cursor-pointer gap-3 rounded-md px-2.5 py-2 transition-colors duration-fast',
                  selected ? 'bg-accent-subtle ring-1 ring-inset ring-accent' : 'hover:bg-surface-sunken',
                )}
              >
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="font-medium text-fg">{meta.label}</span>
                  {lines.map((line, i) => (
                    <span key={i} className={cx('text-label text-fg-secondary', !selected && 'truncate')}>{line}</span>
                  ))}
                  {!boxes[item.id] && selected && (
                    <span className="mt-1 inline-flex items-center gap-1 text-caption text-fg-tertiary">
                      <MapPinOff size={12} aria-hidden="true" /> Location on the page not recorded: find it by eye
                    </span>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  {status ? (
                    <Badge tone={status.tone} icon={status.saving ? <Spinner size={12} /> : status.icon}>
                      {status.text}
                      {status.saving && <span className="sr-only"> (saving)</span>}
                    </Badge>
                  ) : (
                    <ConfidenceBand band={confidenceBand(item.confidence_score, threshold)} score={item.confidence_score} />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
});

FieldList.propTypes = {
  items: PropTypes.array.isRequired,
  decisions: PropTypes.object.isRequired,
  selectedId: PropTypes.string,
  onSelect: PropTypes.func.isRequired,
  onKeyDown: PropTypes.func,
  threshold: PropTypes.number,
  boxes: PropTypes.object.isRequired,
};

export default FieldList;
