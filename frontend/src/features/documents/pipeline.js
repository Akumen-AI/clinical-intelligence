/**
 * A document's journey through processing, as a person needs to see it: which step it is
 * on, and when it has finished, what (if anything) someone has to do next.
 * Statuses come from backend app/models/document.py DocumentStatus (mixed case).
 */
export const STEPS = ['Received', 'Reading', 'Classifying', 'Extracting', 'Done'];

const STEP_OF = {
  queued: 0, new: 0,
  preprocessing: 1, preprocessed: 1, detecting_layout: 1, layout_detected: 1,
  classifying: 2, classified: 2,
  extracting: 3,
};

/**
 * { step, finished, outcome, label, tone, action }
 *   outcome: 'processing' | 'verify' | 'patient' | 'added' | 'processed' | 'manual' | 'failed'
 *   action:  'verify' | 'retry' | null   (what the row offers)
 */
export const stageOf = (doc) => {
  const status = String(doc?.status || 'queued').toLowerCase();
  const pending = doc?.pending_fields ?? 0;
  if (status in STEP_OF) {
    return { step: STEP_OF[status], finished: false, outcome: 'processing', label: `${STEPS[STEP_OF[status]]}…`, tone: 'info', action: null };
  }
  const done = { step: 4, finished: true };
  switch (status) {
    // Which step failed is not recorded, so the steps in between are not claimed as done.
    case 'failed':
      return { ...done, outcome: 'failed', label: 'Failed', tone: 'critical', action: 'retry', pathUnknown: true };
    case 'pending_review':
      return { ...done, outcome: 'manual', label: 'Could not be read', tone: 'caution', action: 'retry', pathUnknown: true };
    case 'unlinked':
      return { ...done, outcome: 'patient', label: 'Needs a patient', tone: 'critical', action: 'verify' };
    case 'committed':
      return pending
        ? { ...done, outcome: 'verify', label: `${pending} to verify`, tone: 'caution', action: 'verify' }
        : { ...done, outcome: 'added', label: 'Added to record', tone: 'success', action: null };
    default: // extracted
      return pending || doc?.needs_manual_review
        ? { ...done, outcome: 'verify', label: pending ? `${pending} to verify` : 'Needs verification', tone: 'caution', action: 'verify' }
        : { ...done, outcome: 'processed', label: 'Processed', tone: 'success', action: null };
  }
};

export const isProcessing = (doc) => !stageOf(doc).finished;

/** Status filters for the documents list. */
export const STATUS_FILTERS = [
  ['all', 'All', () => true],
  ['processing', 'In progress', (s) => s.outcome === 'processing'],
  ['attention', 'Needs a person', (s) => ['verify', 'patient'].includes(s.outcome)],
  ['problems', 'Failed or unreadable', (s) => ['failed', 'manual'].includes(s.outcome)],
  ['done', 'Done', (s) => ['added', 'processed'].includes(s.outcome)],
];

/** "discharge_summary" → "Discharge summary". */
export const documentTypeLabel = (t) => (t ? String(t).replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : null);
