/** A bed count as typed: '' is "not set"; anything else must be a whole number from 1 to 100000. */
export const parseBeds = (text) => {
  const t = String(text ?? '').trim();
  if (!t) return { value: null, ok: true };
  const n = Number(t);
  return Number.isInteger(n) && n >= 1 && n <= 100000 ? { value: n, ok: true } : { value: null, ok: false };
};
