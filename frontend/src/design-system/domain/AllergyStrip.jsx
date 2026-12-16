import PropTypes from 'prop-types';
import { AlertTriangle, CircleHelp, ShieldCheck } from 'lucide-react';
import { cx } from '../cx';

/**
 * Allergies, always visible above a patient's record, in three states that never look alike:
 * allergies present (red when any is severe), "no known allergies" as recorded, and
 * "not recorded", which is a prompt to ask, not reassurance.
 */
export default function AllergyStrip({ state }) {
  if (state.kind === 'present') {
    return (
      <section
        aria-label="Allergies"
        className={cx(
          'flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border px-3 py-2 text-body',
          state.severe ? 'border-critical bg-critical-subtle' : 'border-caution bg-caution-subtle',
        )}
      >
        <span className={cx('inline-flex items-center gap-1.5 font-semibold', state.severe ? 'text-critical' : 'text-caution')}>
          <AlertTriangle size={16} aria-hidden="true" /> Allergies
        </span>
        <ul className="flex flex-wrap gap-x-4 gap-y-1">
          {state.items.map((a, i) => (
            <li key={a.id || i} className="text-fg">
              <strong className="font-semibold">{a.allergen}</strong>
              {(a.reaction || a.severity) && (
                <span className="text-fg-secondary">
                  {`: ${[a.reaction, a.severity && `(${String(a.severity).toLowerCase()})`].filter(Boolean).join(' ')}`}
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>
    );
  }
  if (state.kind === 'nka') {
    return (
      <section aria-label="Allergies" className="flex items-center gap-2 rounded-md border border-border-strong bg-surface px-3 py-2 text-body">
        <ShieldCheck size={16} className="text-success" aria-hidden="true" />
        <strong className="font-semibold">No known allergies</strong>
        <span className="text-fg-secondary">recorded in the patient&apos;s documents</span>
      </section>
    );
  }
  return (
    <section aria-label="Allergies" className="flex items-center gap-2 rounded-md border border-dashed border-caution bg-caution-subtle px-3 py-2 text-body">
      <CircleHelp size={16} className="text-caution" aria-hidden="true" />
      <strong className="font-semibold text-caution">Allergies not recorded</strong>
      <span className="text-fg">No document mentions allergies. Ask the patient before prescribing.</span>
    </section>
  );
}

AllergyStrip.propTypes = {
  state: PropTypes.shape({
    kind: PropTypes.oneOf(['present', 'nka', 'unknown']).isRequired,
    severe: PropTypes.bool,
    items: PropTypes.array,
  }).isRequired,
};
