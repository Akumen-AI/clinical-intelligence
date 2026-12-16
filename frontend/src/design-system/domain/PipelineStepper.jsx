import PropTypes from 'prop-types';
import { cx } from '../cx';
import Spinner from '../primitives/Spinner';

const TONE_TEXT = { info: 'text-info', success: 'text-success', caution: 'text-caution', critical: 'text-critical' };
const TONE_BAR = { info: 'bg-info', success: 'bg-success', caution: 'bg-caution', critical: 'bg-critical' };

/**
 * Where a document is in processing. Compact: a segmented bar plus the current step or
 * outcome in words. Vertical: every step listed, for a detail view.
 */
export default function PipelineStepper({ steps, step, finished, label, tone = 'info', vertical = false, pathUnknown = false }) {
  const words = `Step ${Math.min(step + 1, steps.length)} of ${steps.length}: ${label}`;
  if (vertical) {
    return (
      <ol aria-label="Processing steps" className="flex flex-col gap-2">
        {steps.map((name, i) => {
          const last = i === steps.length - 1;
          // When the path is unknown (a failure at an unrecorded step) only receipt and outcome are shown as reached.
          const state = pathUnknown && i > 0 && !last ? 'unknown'
            : i < step || (finished && i === step) ? 'done' : i === step ? 'current' : 'todo';
          return (
            <li key={name} className="flex items-center gap-2.5 text-body">
              <span
                aria-hidden="true"
                className={cx(
                  'h-2.5 w-2.5 shrink-0 rounded-full',
                  state === 'todo' || state === 'unknown' ? 'border border-border-strong' : last && finished ? TONE_BAR[tone] : state === 'current' ? 'bg-info' : 'bg-fg-secondary',
                )}
              />
              <span className={cx(state === 'todo' || state === 'unknown' ? 'text-fg-tertiary' : 'text-fg', state === 'current' && 'font-semibold')}>
                {last && finished ? label : name}
                {state === 'unknown' && <span className="sr-only"> (not known whether this step completed)</span>}
                {state === 'current' && !finished && <span className="sr-only"> (in progress)</span>}
              </span>
              {state === 'current' && !finished && <Spinner size={12} className="text-info" />}
            </li>
          );
        })}
      </ol>
    );
  }
  return (
    <div className="flex min-w-[150px] flex-col gap-1">
      <div aria-hidden="true" className="flex gap-0.5">
        {steps.map((name, i) => (
          <span
            key={name}
            className={cx(
              'h-1.5 flex-1 rounded-full',
              finished ? TONE_BAR[tone] : i < step ? 'bg-fg-secondary' : i === step ? 'bg-info' : 'bg-surface-sunken',
            )}
          />
        ))}
      </div>
      <span className={cx('flex items-center gap-1.5 text-label font-medium', TONE_TEXT[tone])}>
        {!finished && <Spinner size={12} />}
        <span className="sr-only">{words}</span>
        <span aria-hidden="true">{label}</span>
      </span>
    </div>
  );
}

PipelineStepper.propTypes = {
  steps: PropTypes.arrayOf(PropTypes.string).isRequired,
  step: PropTypes.number.isRequired,
  finished: PropTypes.bool,
  label: PropTypes.string.isRequired,
  tone: PropTypes.oneOf(Object.keys(TONE_TEXT)),
  vertical: PropTypes.bool,
  pathUnknown: PropTypes.bool,
};
