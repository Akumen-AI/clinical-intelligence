/**
 * Server timestamps are UTC but sometimes arrive without a zone ("2026-12-12T08:00:00").
 * Treat those as UTC instead of local time.
 */
export const parseServerDate = (value) => {
  if (!value) return null;
  if (value instanceof Date) return value;
  const s = String(value);
  const hasZone = /(Z|[+-]\d\d:?\d\d)$/.test(s);
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(s);
  const d = new Date(hasZone || isDateOnly ? s : `${s}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** "2 h 10 m", "45 m", "less than a minute". */
export const formatDuration = (ms) => {
  if (ms == null || ms < 0) return '';
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return 'less than a minute';
  const days = Math.floor(minutes / 1440);
  if (days >= 1) return `${days} d ${Math.floor((minutes % 1440) / 60)} h`;
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} h ${minutes % 60} m` : `${minutes} m`;
};

/** "9 Dec 2026, 10:04" in the user's locale and time zone. */
export const formatDateTime = (value) => {
  const d = parseServerDate(value);
  return d
    ? d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '';
};

/** "9 Dec 2026". */
export const formatDate = (value) => {
  const d = parseServerDate(value);
  return d ? d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
};
