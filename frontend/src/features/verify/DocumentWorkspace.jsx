import PropTypes from 'prop-types';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ChevronRight, Lock, RotateCcw, Undo2 } from 'lucide-react';
import { claimDocumentReview, getDocumentFileUrl, releaseDocumentReview, releaseDocumentReviewOnExit } from '../../api';
import { queryKeys } from '../../api/queries';
import {
  Button, Checkbox, Dialog, DocumentViewer, Kbd, Notice, Spinner, useToast, cx,
} from '../../design-system';
import { formatDuration, parseServerDate } from '../../utils/time';
import { GROUPS, fieldMeta, summarize } from './fields';
import useDecisions from './useDecisions';
import useDocumentPage from './useDocumentPage';
import FieldList from './FieldList';
import FieldEditor from './FieldEditor';
import PatientStep from './PatientStep';

const BULK_MIN = 0.7;
const RECLAIM_MS = 10 * 60 * 1000; // the server holds a claim for 15 minutes
const REJECT_REASONS = ['Illegible', 'Wrong value', 'Not in this document', 'Belongs to another patient'];

const groupIndex = Object.fromEntries(GROUPS.map(([id], i) => [id, i]));
const byGroup = (a, b) => (groupIndex[fieldMeta(a.field_name).group] - groupIndex[fieldMeta(b.field_name).group])
  || fieldMeta(a.field_name).label.localeCompare(fieldMeta(b.field_name).label);

/**
 * One document being verified: the page on the left, its fields on the right.
 * Nurses claim the document while it is open (others see it is taken) and release it on leaving.
 * Decisions wait 10 seconds before they are sent, so each one can be undone.
 */
export default function DocumentWorkspace({ documentId, queueItems, isNurse, threshold, nextDocumentId }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const listRef = useRef(null);
  // Opening a document moves focus to its title: screen readers announce it, and the next Tab
  // goes to the patient step or the fields instead of back through the queue.
  const headingRef = useRef(null);
  useEffect(() => { headingRef.current?.focus({ preventScroll: true }); }, []);

  // Keep the fields seen when the document opened: decided items leave the server queue,
  // but stay on screen with their decision.
  const [items, setItems] = useState(() => [...queueItems].sort(byGroup));
  useEffect(() => {
    setItems((current) => {
      const known = new Set(current.map((i) => i.id));
      const added = queueItems.filter((i) => !known.has(i.id));
      return added.length ? [...current, ...added].sort(byGroup) : current;
    });
  }, [queueItems]);

  const [claim, setClaim] = useState(isNurse ? 'claiming' : 'view');
  useEffect(() => {
    if (!isNurse) return undefined;
    let alive = true;
    const take = () => claimDocumentReview(documentId)
      .then(() => alive && setClaim('claimed'))
      .catch((err) => {
        if (!alive) return;
        const status = err.response?.status;
        setClaim((prev) => (status === 404 && prev === 'claimed' ? prev : status === 409 ? 'taken' : status === 404 ? 'gone' : 'error'));
      });
    take();
    const timer = setInterval(take, RECLAIM_MS);
    // Closing the tab never unmounts React: release the hold with a request that outlives the
    // page, so other nurses are not locked out for the 15 minutes it takes to expire.
    const onPageHide = () => releaseDocumentReviewOnExit(documentId);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener('pagehide', onPageHide);
      releaseDocumentReview(documentId).catch(() => { /* expires on its own */ });
    };
  }, [documentId, isNurse]);
  const canDecide = isNurse && claim === 'claimed';
  const reserving = isNurse && claim === 'claiming';
  // Look-only: not a nurse, or a nurse who could not reserve this document.
  const readOnly = !isNurse || claim === 'taken' || claim === 'error' || claim === 'gone';

  const { decisions, decide, decideMany, undo, retry } = useDecisions({
    onSaved: () => queryClient.invalidateQueries({ queryKey: queryKeys.reviewQueue }),
  });

  const patientItem = items.find((i) => i.field_name === 'patient_assignment');
  const fieldItems = useMemo(() => items.filter((i) => i.field_name !== 'patient_assignment'), [items]);
  const patientDecision = patientItem ? decisions[patientItem.id] : null;
  const patientResolved = !patientItem || (patientDecision && patientDecision.status !== 'failed');
  const remaining = fieldItems.filter((i) => !decisions[i.id]);
  const allDecided = items.length > 0 && items.every((i) => decisions[i.id] && decisions[i.id].status !== 'failed');
  const allSaved = allDecided && items.every((i) => decisions[i.id].status === 'saved');

  const [selectedId, setSelectedId] = useState(null);
  const [mode, setMode] = useState('view'); // 'view' | 'edit' | 'reject'
  const [bulkOpen, setBulkOpen] = useState(false);
  const [attested, setAttested] = useState(false);
  const selected = fieldItems.find((i) => i.id === selectedId) || null;

  useEffect(() => {
    if (!selectedId && fieldItems.length) setSelectedId(fieldItems[0].id);
  }, [selectedId, fieldItems]);

  const { boxes, imageUrl, imageLoading, imageError } = useDocumentPage(documentId, items);

  const summaryRef = useRef(null);
  // After a decision, keep the keyboard in the field list; with no fields left to show, go to the summary.
  const focusList = () => requestAnimationFrame(() => (listRef.current || summaryRef.current)?.focus());
  const select = useCallback((id) => {
    setSelectedId(id);
    setMode('view');
  }, []);

  const nextUndecided = (afterId, pendingIds = []) => {
    const open = fieldItems.filter((i) => !decisions[i.id] && !pendingIds.includes(i.id));
    const start = fieldItems.findIndex((i) => i.id === afterId);
    return open.find((i) => fieldItems.indexOf(i) > start) || open[0] || null;
  };

  const record = (item, decision, message) => {
    decide(item.id, { ...decision, label: fieldMeta(item.field_name).label });
    toast({
      title: message,
      tone: decision.action === 'reject' ? 'neutral' : 'success',
      action: { label: 'Undo', onAction: () => { undo(item.id); select(item.id); focusList(); } },
    });
    const next = nextUndecided(item.id, [item.id]);
    setMode('view');
    if (next) setSelectedId(next.id);
    focusList();
  };

  const confirmSelected = () => {
    if (!selected || decisions[selected.id]) return;
    record(selected, { action: 'approve' }, `${fieldMeta(selected.field_name).label} confirmed`);
  };
  const saveEdit = (value) => {
    if (!selected) return;
    record(
      selected,
      { action: 'approve', correctedValue: value },
      value == null ? `${fieldMeta(selected.field_name).label} confirmed (no changes)` : `${fieldMeta(selected.field_name).label} corrected and confirmed`,
    );
  };
  const reject = (reason) => {
    if (!selected) return;
    record(selected, { action: 'reject', reason }, `${fieldMeta(selected.field_name).label} rejected: ${reason}`);
  };
  const undoSelected = () => {
    const target = selected && decisions[selected.id] ? selected.id
      : Object.entries(decisions).filter(([, d]) => d.status === 'pending').sort((a, b) => b[1].at - a[1].at)[0]?.[0];
    if (!target) return;
    if (undo(target).length) {
      select(target);
      toast({ title: `${decisions[target].label || 'Decision'} undone` });
    } else {
      toast({ title: 'Already saved', description: 'This decision has been written to the record and cannot be undone here.' });
    }
  };

  const linkPatient = ({ patientId, name }) => {
    decide(patientItem.id, { action: 'approve', correctedValue: patientId, label: `Linked to ${name || 'patient'}` });
    toast({
      title: `Linked to ${name || 'the patient'}`,
      tone: 'success',
      action: { label: 'Undo', onAction: () => undo(patientItem.id) },
    });
    focusList();
  };

  const bulkItems = remaining.filter((i) => i.confidence_score >= BULK_MIN);
  const confirmBulk = () => {
    const entries = bulkItems.map((i) => ({ id: i.id, action: 'approve', label: fieldMeta(i.field_name).label }));
    decideMany(entries);
    setBulkOpen(false);
    setAttested(false);
    toast({
      title: `${entries.length} field${entries.length === 1 ? '' : 's'} confirmed`,
      tone: 'success',
      action: { label: 'Undo', onAction: () => undo(entries.map((e) => e.id)) },
    });
    const next = nextUndecided(selectedId, entries.map((e) => e.id));
    if (next) setSelectedId(next.id);
    focusList();
  };

  const onListKey = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const idx = fieldItems.findIndex((i) => i.id === selectedId);
    const move = (d) => {
      e.preventDefault();
      const next = fieldItems[Math.min(fieldItems.length - 1, Math.max(0, idx + d))];
      if (next) select(next.id);
    };
    switch (e.key) {
      case 'ArrowDown': case 'j': return move(1);
      case 'ArrowUp': case 'k': return move(-1);
      case 'Home': e.preventDefault(); return fieldItems[0] && select(fieldItems[0].id);
      case 'End': e.preventDefault(); return fieldItems.length && select(fieldItems[fieldItems.length - 1].id);
      case 'u': case 'U': e.preventDefault(); return canDecide && undoSelected();
      default: break;
    }
    if (!canDecide || !patientResolved || !selected || decisions[selected.id]) return undefined;
    switch (e.key) {
      case 'Enter': e.preventDefault(); return confirmSelected();
      case 'e': case 'E': e.preventDefault(); return setMode('edit');
      case 'r': case 'R': e.preventDefault(); return setMode('reject');
      default: return undefined;
    }
  };

  const meta = selected ? fieldMeta(selected.field_name) : null;
  const selectedDecision = selected ? decisions[selected.id] : null;
  const filename = items[0]?.document_filename || 'Untitled document';
  const createdAt = parseServerDate(items.reduce((min, i) => (!min || i.created_at < min ? i.created_at : min), null));
  const decidedCount = fieldItems.filter((i) => decisions[i.id]).length;
  const failedCount = items.filter((i) => decisions[i.id]?.status === 'failed').length;
  const counts = items.reduce((c, i) => {
    const d = decisions[i.id];
    if (!d) return c;
    if (i.field_name === 'patient_assignment') return c;
    if (d.action === 'reject') c.rejected += 1;
    else if (d.correctedValue != null) c.corrected += 1;
    else c.confirmed += 1;
    return c;
  }, { confirmed: 0, corrected: 0, rejected: 0 });

  const viewerBoxes = items.map((i) => ({
    id: i.id,
    label: fieldMeta(i.field_name).label,
    bbox: boxes[i.id],
    state: decisions[i.id]?.action === 'reject' ? 'rejected' : decisions[i.id] ? 'confirmed' : 'pending',
  }));

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <DocumentViewer
        src={imageUrl}
        alt={`Page 1 of ${filename}`}
        loading={imageLoading}
        error={imageError}
        boxes={viewerBoxes}
        selectedId={patientResolved ? selectedId : patientItem?.id}
        onSelectBox={(id) => { if (id !== patientItem?.id) { select(id); focusList(); } }}
        originalUrl={getDocumentFileUrl(documentId)}
        caption={<><span className="font-medium text-fg">{filename}</span> · page 1</>}
      />

      <section aria-label="Verification" className="flex w-[440px] shrink-0 flex-col border-l border-border bg-surface">
        <header className="flex flex-col gap-2 border-b border-border p-4">
          <h2 ref={headingRef} tabIndex={-1} className="truncate text-title font-semibold focus:outline-none" title={filename}>{filename}</h2>
          <p className="text-label text-fg-secondary">
            {createdAt ? `Waiting ${formatDuration(Date.now() - createdAt.getTime())}` : ''}
            {claim === 'claimed' && ' · Reserved for you while it is open'}
          </p>
          {patientItem && (
            <ol aria-label="Steps" className="flex items-center gap-2 text-label">
              <li className={cx('flex items-center gap-1.5', patientResolved ? 'text-success' : 'font-semibold text-fg')}>
                {patientResolved ? <CheckCircle2 size={14} aria-hidden="true" /> : <span aria-hidden="true">1</span>}
                Patient{patientResolved && <span className="sr-only"> (done)</span>}
              </li>
              <li aria-hidden="true" className="h-px flex-1 bg-border-strong" />
              <li className={cx('flex items-center gap-1.5', patientResolved ? 'font-semibold text-fg' : 'text-fg-tertiary')}>
                {!patientResolved && <Lock size={12} aria-hidden="true" />}2 Fields · {fieldItems.length ? `${decidedCount} of ${fieldItems.length}` : 'none to check'}
              </li>
            </ol>
          )}
          {!patientItem && <p className="text-label font-semibold">{decidedCount} of {fieldItems.length} fields decided</p>}
          {!isNurse && <Notice tone="info">View only. Nurses make verification decisions.</Notice>}
          {claim === 'taken' && <Notice tone="caution" title="Someone else is reviewing this document">You can look, but not decide, until they finish or their hold expires.</Notice>}
          {claim === 'error' && <Notice tone="critical">This document could not be reserved for you. Refresh the queue and try again.</Notice>}
          {failedCount > 0 && (
            <Notice tone="critical" title={`${failedCount} decision${failedCount === 1 ? ' was' : 's were'} not saved`}>
              {items.filter((i) => decisions[i.id]?.status === 'failed').map((i) => (
                <span key={i.id} className="flex items-center gap-2">
                  {fieldMeta(i.field_name).label}: {decisions[i.id].error}
                  <button type="button" className="font-semibold underline" onClick={() => retry(i.id)}>Retry</button>
                </span>
              ))}
            </Notice>
          )}
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {reserving && (
            <p role="status" className="flex items-center gap-2 p-4 text-body text-fg-secondary"><Spinner size={16} /> Reserving this document for you…</p>
          )}
          {!reserving && patientItem && !patientResolved && (
            <PatientStep item={patientItem} canDecide={canDecide} onLink={linkPatient} />
          )}

          {patientItem && patientResolved && (
            <div className="flex items-center gap-2 border-b border-border px-4 py-2 text-label">
              <CheckCircle2 size={14} className="text-success" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{patientDecision.label}</span>
              {patientDecision.status === 'pending' && (
                <button type="button" className="inline-flex items-center gap-1 font-semibold text-accent" onClick={() => undo(patientItem.id)}>
                  <Undo2 size={12} aria-hidden="true" /> Undo
                </button>
              )}
            </div>
          )}

          {allDecided && (
            <div ref={summaryRef} tabIndex={-1} className="m-4 flex flex-col gap-3 rounded-lg border border-success/40 bg-success-subtle p-4 focus:outline-none">
              <p className="flex items-center gap-2 font-semibold text-success">
                <CheckCircle2 size={16} aria-hidden="true" />
                {fieldItems.length ? 'Every field has a decision' : 'Patient confirmed. Nothing else in this document needs checking.'}
              </p>
              {(fieldItems.length > 0 || !allSaved) && (
                <p className="text-body text-fg">
                  {fieldItems.length > 0 && `${counts.confirmed} confirmed · ${counts.corrected} corrected · ${counts.rejected} rejected`}
                  {fieldItems.length > 0 && !allSaved && ' · '}
                  {!allSaved && 'Saved after a few seconds; until then you can undo.'}
                </p>
              )}
              {nextDocumentId ? (
                <Button as={Link} to={`/verify?documentId=${encodeURIComponent(nextDocumentId)}`} variant="primary" trailing={<ChevronRight size={16} />} className="self-start">
                  Next document
                </Button>
              ) : (
                <p className="text-label text-fg-secondary">That was the last document in the queue.</p>
              )}
            </div>
          )}

          {!reserving && (patientResolved || readOnly) && mode !== 'edit' && fieldItems.length > 0 && (
            <FieldList
              ref={listRef}
              items={fieldItems}
              decisions={decisions}
              selectedId={selectedId}
              onSelect={(id) => { select(id); focusList(); }}
              onKeyDown={onListKey}
              threshold={threshold}
              boxes={boxes}
            />
          )}

          {mode === 'edit' && selected && (
            <div className="p-4">
              <h3 className="mb-3 text-body-lg font-semibold">Correct {meta.label.toLowerCase()}</h3>
              <FieldEditor meta={meta} raw={selected.extracted_value} onSave={saveEdit} onCancel={() => { setMode('view'); focusList(); }} />
            </div>
          )}
        </div>

        {canDecide && patientResolved && selected && mode !== 'edit' && (
          <footer className="flex flex-col gap-2 border-t border-border p-3">
            {selectedDecision ? (
              <div className="flex items-center gap-2">
                <span className="flex-1 text-label text-fg-secondary">
                  {selectedDecision.status === 'pending' ? 'Saving in a few seconds.' : selectedDecision.status === 'saving' ? 'Saving…' : selectedDecision.status === 'saved' ? 'Saved to the record.' : 'Not saved.'}
                </span>
                {selectedDecision.status === 'failed' && <Button size="sm" icon={<RotateCcw size={14} />} onClick={() => retry(selected.id)}>Retry</Button>}
                {(selectedDecision.status === 'pending' || selectedDecision.status === 'failed') && (
                  <Button size="sm" icon={<Undo2 size={14} />} onClick={undoSelected} trailing={<Kbd>U</Kbd>}>Undo</Button>
                )}
              </div>
            ) : mode === 'reject' ? (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-label font-semibold text-critical">Why is this value wrong?</legend>
                <div className="flex flex-wrap gap-1.5">
                  {REJECT_REASONS.map((reason) => (
                    <Button key={reason} size="sm" variant="danger" onClick={() => reject(reason)}>{reason}</Button>
                  ))}
                </div>
                <Button size="sm" variant="ghost" className="self-start" onClick={() => { setMode('view'); focusList(); }}>Cancel</Button>
              </fieldset>
            ) : (
              <div className="flex items-center gap-2">
                <Button onClick={() => setMode('reject')} trailing={<Kbd>R</Kbd>}>Reject</Button>
                <Button onClick={() => setMode('edit')} trailing={<Kbd>E</Kbd>}>Edit</Button>
                <Button variant="primary" className="ml-auto" onClick={confirmSelected} trailing={<Kbd inverse>Enter</Kbd>}>
                  Confirm
                </Button>
              </div>
            )}
            {!selectedDecision && mode === 'view' && bulkItems.length > 1 && (
              <button type="button" className="self-start text-label text-accent underline underline-offset-2" onClick={() => setBulkOpen(true)}>
                Confirm the {bulkItems.length} fields at 70% confidence or more…
              </button>
            )}
          </footer>
        )}
      </section>

      <Dialog
        open={bulkOpen}
        onOpenChange={(o) => { setBulkOpen(o); if (!o) setAttested(false); }}
        title={`Confirm ${bulkItems.length} fields together?`}
        description="Each value goes into the patient record as it is. You can undo for a few seconds afterwards."
        size="lg"
        footer={(
          <>
            <Button onClick={() => setBulkOpen(false)}>Cancel</Button>
            <Button variant="primary" disabled={!attested} onClick={confirmBulk}>Confirm {bulkItems.length} fields</Button>
          </>
        )}
      >
        <ul className="mb-4 flex flex-col divide-y divide-border rounded-md border border-border">
          {bulkItems.map((i) => (
            <li key={i.id} className="flex flex-col gap-0.5 px-3 py-2">
              <span className="font-medium">{fieldMeta(i.field_name).label}</span>
              {summarize(i.extracted_value, fieldMeta(i.field_name), 4).map((line, n) => (
                <span key={n} className="text-label text-fg-secondary">{line}</span>
              ))}
            </li>
          ))}
        </ul>
        <Checkbox
          label="I have checked each of these values against the document"
          checked={attested}
          onChange={(e) => setAttested(e.target.checked)}
        />
      </Dialog>
    </div>
  );
}

DocumentWorkspace.propTypes = {
  documentId: PropTypes.string.isRequired,
  queueItems: PropTypes.array.isRequired,
  isNurse: PropTypes.bool.isRequired,
  threshold: PropTypes.number,
  nextDocumentId: PropTypes.string,
};
