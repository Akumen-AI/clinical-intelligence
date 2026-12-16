/** Pure helpers for the compliance logs. */
import { humanizeAction } from '../home/homeData';

export { humanizeAction };

/** Date inputs (YYYY-MM-DD) as an inclusive range of whole days for the API. */
export const dayRange = (from, to) => ({
  start_date: from ? `${from}T00:00:00` : undefined,
  end_date: to ? `${to}T23:59:59` : undefined,
});

export const PAGE_SIZE = 50;

/** Ask for one row more than a page, so we know whether an older page exists. */
export const pageOf = (rows = [], size = PAGE_SIZE) => ({ rows: rows.slice(0, size), hasMore: rows.length > size });

export const DECISIONS = {
  accept: { label: 'Confirmed', tone: 'success' },
  edit: { label: 'Edited', tone: 'info' },
  reject: { label: 'Rejected', tone: 'caution' },
};

/** What a correction did to the value, in words. Values only appear when the server sent them. */
export const describeChange = (row) => {
  if (row.action === 'reject') return { text: 'Value rejected', before: row.values_visible ? row.before_value : null, after: null };
  if (row.action === 'accept') return { text: 'Kept as read', before: null, after: row.values_visible ? row.after_value : null };
  if (!row.value_changed) return { text: 'Unchanged', before: null, after: null };
  return { text: 'Value changed', before: row.values_visible ? row.before_value : null, after: row.values_visible ? row.after_value : null };
};

export const ROLE_WORDS = {
  nurse: 'Nurse', doctor: 'Doctor', hospital_admin: 'Hospital admin', department_head: 'Department head', compliance: 'Compliance', it: 'IT',
};

/** "ana@hospital.org · Nurse", or "System" for events without a person. */
export const actorLabel = (email, role) => {
  if (!email) return 'System or removed account';
  const r = ROLE_WORDS[String(role || '').toLowerCase()];
  return r ? `${email} · ${r}` : email;
};

/** An event's context as rows of label and text; nested values are shown as compact JSON. */
export const contextRows = (context) => {
  if (!context || typeof context !== 'object') return [];
  return Object.entries(context).map(([key, value]) => [
    humanizeAction(key),
    value !== null && typeof value === 'object' ? JSON.stringify(value) : String(value),
  ]);
};

export const uploadAccepted = (row) => String(row?.status || '').toUpperCase() === 'ACCEPTED';
