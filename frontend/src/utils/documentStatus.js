// Pipeline states as produced by the backend (app/models/document.py DocumentStatus).
// A document stops being polled once it reaches one of these.
export const TERMINAL_STATUSES = new Set([
  'extracted', // pipeline finished
  'failed', // processing failed or the queue was unavailable (see rejection reason)
  'committed', // written to the canonical record
  'unlinked', // extracted but not yet linked to a patient
  'pending_review', // nothing could be extracted; a human must look at the scan
]);

export const isTerminalStatus = (status) => TERMINAL_STATUSES.has(String(status || '').toLowerCase());

export const POLL = {
  minDelayMs: 2000,
  maxDelayMs: 10000,
  backoff: 1.25,
  // Stop after ~15 minutes of polling one document; the user can refresh manually.
  maxAttempts: 120,
};

export const nextPollDelay = (delay) => Math.min(Math.round(delay * POLL.backoff), POLL.maxDelayMs);

export const STATUS_LABELS = {
  queued: 'Queued',
  new: 'Queued',
  preprocessing: 'Preprocessing...',
  preprocessed: 'Detecting layout...',
  detecting_layout: 'Detecting layout...',
  layout_detected: 'Classifying...',
  classifying: 'Classifying...',
  classified: 'Extracting fields...',
  extracting: 'Extracting fields...',
  extracted: 'Extracted',
  failed: 'Failed',
  committed: 'Committed',
  unlinked: 'Unlinked',
  pending_review: 'Needs Manual Review',
};

export const statusLabel = (status) => STATUS_LABELS[String(status || '').toLowerCase()] || status || 'Queued';
