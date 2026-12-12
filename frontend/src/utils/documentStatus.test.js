import { describe, it, expect } from 'vitest';
import { isTerminalStatus, nextPollDelay, POLL, statusLabel } from './documentStatus';

describe('document polling rules', () => {
  it.each(['extracted', 'failed', 'committed', 'unlinked', 'pending_review', 'FAILED'])(
    'stops polling at terminal status %s',
    (status) => expect(isTerminalStatus(status)).toBe(true)
  );

  it.each(['QUEUED', 'preprocessing', 'preprocessed', 'classifying', 'classified', 'extracting', '', null])(
    'keeps polling while %s',
    (status) => expect(isTerminalStatus(status)).toBe(false)
  );

  it('backs off up to the maximum delay', () => {
    let delay = POLL.minDelayMs;
    for (let i = 0; i < 50; i += 1) delay = nextPollDelay(delay);
    expect(delay).toBe(POLL.maxDelayMs);
  });

  it('labels the manual-review end state clearly', () => {
    expect(statusLabel('pending_review')).toBe('Needs Manual Review');
    expect(statusLabel('QUEUED')).toBe('Queued');
  });
});
