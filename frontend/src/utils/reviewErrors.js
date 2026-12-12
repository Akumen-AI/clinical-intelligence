// Review actions can lose a race with another reviewer (HTTP 409). Callers reload the
// queue in that case so the stale item disappears.
export const isConflict = (err) => err?.response?.status === 409;

export const describeReviewError = (err, fallback = 'Action failed') => {
  if (isConflict(err)) {
    return err.response?.data?.detail || 'Another reviewer is working on this item. The queue has been refreshed.';
  }
  const detail = err?.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) return detail.map((e) => e.msg || JSON.stringify(e)).join('; ');
  return fallback;
};
