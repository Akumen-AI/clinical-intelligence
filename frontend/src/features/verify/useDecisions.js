import { useCallback, useEffect, useRef, useState } from 'react';
import { submitReviewAction } from '../../api';
import { describeReviewError } from '../../utils/reviewErrors';

/** How long a decision can be undone before it is sent. Matches the undo toast. */
export const UNDO_MS = 10_000;

/**
 * Decisions on review items, held for UNDO_MS before they are sent, because the server
 * writes an approval to the patient record at once and has no undo.
 *
 * decisions[itemId] = { action, correctedValue, reason, label, status }
 *   status: 'pending' (can be undone) → 'saving' → 'saved' | 'failed' (error message in `error`)
 *
 * Leaving the document (unmount) sends everything still pending. Closing the tab while
 * something is unsent asks the browser to confirm, and starts sending.
 */
export default function useDecisions({ onSaved } = {}) {
  const [decisions, setDecisions] = useState({});
  const timers = useRef(new Map());
  // The current decisions, readable synchronously from timers and handlers.
  const latest = useRef(decisions);
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;

  const patch = useCallback((id, fields) => {
    if (!latest.current[id]) return;
    latest.current = { ...latest.current, [id]: { ...latest.current[id], ...fields } };
    setDecisions(latest.current);
  }, []);

  const send = useCallback(async (id) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    const decision = latest.current[id];
    if (!decision || decision.status !== 'pending') return;
    patch(id, { status: 'saving' });
    try {
      await submitReviewAction(id, decision.action, decision.correctedValue ?? null, decision.reason ?? null);
      patch(id, { status: 'saved', error: null });
      onSavedRef.current?.(id, decision);
    } catch (error) {
      patch(id, { status: 'failed', error: describeReviewError(error, 'This decision was not saved.') });
    }
  }, [patch]);

  // State changes are computed from `latest` outside React's updater functions, which may run
  // later or twice; timers are started here, never inside an updater.
  const commit = useCallback((next) => {
    latest.current = next;
    setDecisions(next);
  }, []);

  /** Record decisions for several items at once (one Undo covers them all). */
  const decideMany = useCallback((entries) => {
    const next = { ...latest.current };
    for (const { id, ...decision } of entries) next[id] = { ...decision, status: 'pending', error: null, at: Date.now() };
    commit(next);
    for (const { id } of entries) {
      clearTimeout(timers.current.get(id));
      timers.current.set(id, setTimeout(() => send(id), UNDO_MS));
    }
  }, [commit, send]);

  const decide = useCallback((id, decision) => decideMany([{ id, ...decision }]), [decideMany]);

  /** Undo pending (or failed) decisions. Returns the ids undone; saved ones cannot be. */
  const undo = useCallback((ids) => {
    const next = { ...latest.current };
    const undone = [].concat(ids).filter((id) => next[id]?.status === 'pending' || next[id]?.status === 'failed');
    for (const id of undone) {
      clearTimeout(timers.current.get(id));
      timers.current.delete(id);
      delete next[id];
    }
    if (undone.length) commit(next);
    return undone;
  }, [commit]);

  /** Send a failed decision again. */
  const retry = useCallback((id) => {
    if (!latest.current[id]) return;
    commit({ ...latest.current, [id]: { ...latest.current[id], status: 'pending', error: null } });
    send(id);
  }, [commit, send]);

  /** Send everything still pending now. */
  const flush = useCallback(() => Promise.all(
    Object.entries(latest.current).filter(([, d]) => d.status === 'pending').map(([id]) => send(id)),
  ), [send]);

  useEffect(() => {
    const onBeforeUnload = (e) => {
      const unsent = Object.values(latest.current).some((d) => d.status === 'pending' || d.status === 'saving');
      if (!unsent) return undefined;
      flush();
      e.preventDefault();
      e.returnValue = '';
      return '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    const pendingTimers = timers.current;
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      // Leaving the document: nothing the reviewer decided may be lost.
      flush();
      pendingTimers.forEach((t) => clearTimeout(t));
    };
  }, [flush]);

  return { decisions, decide, decideMany, undo, retry, flush };
}
