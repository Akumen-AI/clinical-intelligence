import { describe, it, expect } from 'vitest';
import { summarizeQueue } from './queueSummary';

const NOW = Date.parse('2026-12-14T12:00:00Z');
const item = (doc, field, createdAt, extra = {}) => ({
  document_id: doc, document_filename: `${doc}.pdf`, field_name: field, created_at: createdAt, ...extra,
});

describe('summarizeQueue', () => {
  it('groups fields into documents and finds the oldest wait', () => {
    const s = summarizeQueue([
      item('a', 'medications', '2026-12-14T10:00:00'), // no zone: read as UTC
      item('a', 'labs', '2026-12-14T11:00:00'),
      item('b', 'patient_assignment', '2026-12-14T11:30:00Z'),
    ], 'me', NOW);
    expect(s.total).toBe(2);
    expect(s.needsPatient).toBe(1);
    expect(s.oldestWaitMs).toBe(2 * 60 * 60 * 1000);
    expect(s.documents[0].documentId).toBe('b'); // needs a patient → first
    expect(s.documents[1].fields).toBe(2);
  });

  it('counts only live claims as mine', () => {
    const s = summarizeQueue([
      item('a', 'x', '2026-12-14T11:00:00Z', { claimed_by: 'me', claimed_at: '2026-12-14T11:55:00Z' }),
      item('b', 'x', '2026-12-14T11:00:00Z', { claimed_by: 'me', claimed_at: '2026-12-14T11:00:00Z' }), // expired
    ], 'me', NOW);
    expect(s.mine).toBe(1);
  });

  it('keeps each document\'s lowest confidence', () => {
    const s = summarizeQueue([
      item('a', 'x', '2026-12-14T11:00:00Z', { confidence_score: 0.7 }),
      item('a', 'y', '2026-12-14T11:00:00Z', { confidence_score: 0.4 }),
    ], 'me', NOW);
    expect(s.documents[0].minConfidence).toBe(0.4);
  });

  it('handles an empty queue', () => {
    expect(summarizeQueue([], 'me', NOW)).toMatchObject({ total: 0, needsPatient: 0, oldestWaitMs: null, mine: 0 });
  });
});
