export const isFailed = (doc) => String(doc?.status || '').toLowerCase() === 'failed';

const ACRONYMS = new Set(['rag', 'nl', 'pdf', 'csv', 'xlsx', 'llm', 'ocr', 'mrn', 'id', 'api', 'it']);

/** "hospital_dashboard_viewed" → "Hospital dashboard viewed"; "rag_query" → "RAG query". */
export const humanizeAction = (action = '') => {
  const words = String(action).split(/[_.\s]+/).filter(Boolean)
    .map((w) => (ACRONYMS.has(w.toLowerCase()) ? w.toUpperCase() : w.toLowerCase()));
  if (!words.length) return '';
  const [first, ...rest] = words;
  return [first[0].toUpperCase() + first.slice(1), ...rest].join(' ');
};

export const greeting = (date = new Date()) => {
  const h = date.getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
};

/** Metric value for display: thousands separators; percentages keep one decimal. */
export const formatMetric = (value, unit) => {
  if (value == null || value === '') return '—';
  if (typeof value !== 'number') return String(value);
  if (unit === '%' || unit === 'percent') return `${value.toFixed(1)}`;
  return Number.isInteger(value) ? value.toLocaleString() : value.toLocaleString(undefined, { maximumFractionDigits: 1 });
};
