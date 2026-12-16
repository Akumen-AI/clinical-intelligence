/** Pure helpers for Insights: date ranges, trend buckets, report filter wording, schedule frequencies. */

const iso = (d) => d.toISOString().slice(0, 10);

/** Date-range presets, newest last. Returns { start, end } as YYYY-MM-DD. */
export const RANGE_PRESETS = [
  ['30d', 'Last 30 days', 30],
  ['90d', 'Last 90 days', 90],
  ['12m', 'Last 12 months', 365],
];
export const rangeFor = (preset, today = new Date()) => {
  const days = RANGE_PRESETS.find(([id]) => id === preset)?.[2] ?? 30;
  const end = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - (days - 1));
  return { start: iso(start), end: iso(end) };
};

/**
 * Admissions arrive one row per visit ({ date, value }). Count them per day (ranges up to
 * 62 days) or per month, and include empty periods as 0 so the trend is honest.
 */
export const bucketVisits = (rows = [], start, end) => {
  const s = new Date(`${start}T00:00:00Z`);
  const e = new Date(`${end}T00:00:00Z`);
  const days = Math.round((e - s) / 86400000) + 1;
  const monthly = days > 62;
  const keyOf = (d) => (monthly ? d.slice(0, 7) : d.slice(0, 10));
  const counts = new Map();
  for (const r of rows) {
    if (!r?.date) continue;
    const k = keyOf(String(r.date));
    counts.set(k, (counts.get(k) || 0) + (Number(r.value) || 1));
  }
  const out = [];
  const cursor = new Date(s);
  while (cursor <= e) {
    const k = keyOf(iso(cursor));
    if (!out.length || out[out.length - 1].key !== k) out.push({ key: k, count: counts.get(k) || 0 });
    if (monthly) { cursor.setUTCMonth(cursor.getUTCMonth() + 1, 1); } else { cursor.setUTCDate(cursor.getUTCDate() + 1); }
  }
  const label = (k) => (monthly
    ? new Date(`${k}-01T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' })
    : new Date(`${k}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' }));
  return { period: monthly ? 'month' : 'day', data: out.map(({ key, count }) => ({ label: label(key), count })) };
};

/**
 * A report grouped by month (YYYY-MM) or day (YYYY-MM-DD) only lists periods that have
 * records. Put them in order, add the missing periods as 0 so the axis keeps real time,
 * and word the labels. Anything else, or a span too long to draw per period, comes back
 * as it was.
 */
export const fillTimeSeries = (rows = [], maxPeriods = 400) => {
  const labels = rows.map((r) => String(r?.label ?? ''));
  const monthly = labels.length > 0 && labels.every((l) => /^\d{4}-\d{2}$/.test(l));
  const daily = labels.length > 0 && labels.every((l) => /^\d{4}-\d{2}-\d{2}$/.test(l));
  if (!monthly && !daily) return rows;
  const counts = new Map();
  rows.forEach((r, i) => counts.set(labels[i], (counts.get(labels[i]) || 0) + (Number(r.count) || 0)));
  const keys = [...counts.keys()].sort();
  const cursor = new Date(`${keys[0]}${monthly ? '-01' : ''}T00:00:00Z`);
  const last = keys[keys.length - 1];
  const out = [];
  for (;;) {
    const k = monthly ? iso(cursor).slice(0, 7) : iso(cursor);
    if (k > last) break;
    if (out.length >= maxPeriods) return rows;
    out.push({ key: k, count: counts.get(k) || 0 });
    if (monthly) { cursor.setUTCMonth(cursor.getUTCMonth() + 1, 1); } else { cursor.setUTCDate(cursor.getUTCDate() + 1); }
  }
  const word = (k) => (monthly
    ? new Date(`${k}-01T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' })
    : new Date(`${k}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }));
  return out.map(({ key, count }) => ({ label: word(key), count }));
};

/** Report filters, in words, in a stable order. */
export const FILTER_LABELS = {
  diagnosis_contains: 'Diagnosis mentions',
  icd10_code: 'ICD-10 code',
  snomed_code: 'SNOMED code',
  medication_contains: 'Medication mentions',
  rxnorm_code: 'RxNorm code',
  loinc_code: 'LOINC code',
  department: 'Department',
  date_from: 'From',
  date_to: 'To',
};
export const GROUPINGS = [
  ['department', 'Department'],
  ['diagnosis', 'Diagnosis'],
  ['medication', 'Medication'],
  ['lab_result', 'Lab test'],
  ['month', 'Month'],
  ['date', 'Day'],
];

/** The plan as chips: [{ key, label, value }] for each filter that is set. */
export const filterChips = (filters = {}) => Object.keys(FILTER_LABELS)
  .filter((k) => filters[k] != null && filters[k] !== '')
  .map((k) => ({ key: k, label: FILTER_LABELS[k], value: String(filters[k]) }));

/** Readable frequencies for schedules (stored as 5-field cron, UTC). */
export const FREQUENCIES = [
  ['daily', 'Every day at 07:00', '0 7 * * *'],
  ['weekly', 'Every Monday at 07:00', '0 7 * * 1'],
  ['monthly', 'On the 1st of each month at 07:00', '0 7 1 * *'],
];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "0 7 * * 1" → "Every Monday at 07:00 UTC"; unknown patterns are shown as they are. */
export const describeCron = (cron = '') => {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return cron;
  const [min, hour, dom, mon, dow] = parts;
  if (!/^\d+$/.test(min) || !/^\d+$/.test(hour) || mon !== '*') return `Custom (${cron})`;
  const time = `${hour.padStart(2, '0')}:${min.padStart(2, '0')} UTC`;
  if (dom === '*' && dow === '*') return `Every day at ${time}`;
  if (dom === '*' && /^[0-6]$/.test(dow)) return `Every ${DAYS[Number(dow)]} at ${time}`;
  if (/^\d+$/.test(dom) && dow === '*') return `On day ${dom} of each month at ${time}`;
  return `Custom (${cron})`;
};
