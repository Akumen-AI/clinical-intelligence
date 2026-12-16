import PropTypes from 'prop-types';
import { AlertTriangle, Check, Octagon } from 'lucide-react';
import Badge from '../primitives/Badge';
import Tooltip from '../primitives/Tooltip';

const BANDS = {
  high: { tone: 'success', label: 'High', Icon: Check, hint: 'Likely correct' },
  check: { tone: 'caution', label: 'Check', Icon: AlertTriangle, hint: 'Compare with the document' },
  low: { tone: 'critical', label: 'Low', Icon: Octagon, hint: 'Likely wrong or unreadable' },
};

/**
 * Extraction confidence as a band with an icon and a word, never a bare decimal.
 * The score is available on hover for those who want it.
 */
export default function ConfidenceBand({ band, score }) {
  const b = BANDS[band] || BANDS.low;
  const pct = typeof score === 'number' ? `${Math.round(score * 100)}% confidence. ` : '';
  return (
    <Tooltip content={`${pct}${b.hint}.`}>
      <span className="inline-flex">
        <Badge tone={b.tone} icon={<b.Icon size={12} aria-hidden="true" />}>
          <span className="sr-only">Confidence </span>
          {b.label}
          <span className="sr-only">: {b.hint}</span>
        </Badge>
      </span>
    </Tooltip>
  );
}

ConfidenceBand.propTypes = { band: PropTypes.oneOf(Object.keys(BANDS)).isRequired, score: PropTypes.number };
