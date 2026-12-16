import PropTypes from 'prop-types';

/** A small trend line for a series of numbers, oldest to newest; the latest point is marked. */
export default function Sparkline({ values, label, width = 120, height = 32, highlight = false }) {
  const nums = values.filter((v) => typeof v === 'number');
  if (nums.length < 2) return null;
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = max - min || 1;
  const pad = 4;
  const pts = nums.map((v, i) => [
    pad + (i * (width - 2 * pad)) / (nums.length - 1),
    height - pad - ((v - min) / span) * (height - 2 * pad),
  ]);
  const [lx, ly] = pts[pts.length - 1];
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} className="shrink-0">
      <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke="rgb(var(--fg-secondary))" strokeWidth="1.5" strokeLinejoin="round" />
      <circle cx={lx} cy={ly} r="3.5" fill={highlight ? 'rgb(var(--critical))' : 'rgb(var(--fg))'} />
    </svg>
  );
}

Sparkline.propTypes = {
  values: PropTypes.arrayOf(PropTypes.number).isRequired,
  label: PropTypes.string.isRequired,
  width: PropTypes.number,
  height: PropTypes.number,
  highlight: PropTypes.bool,
};
