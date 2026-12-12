import { describe, it, expect } from 'vitest';
import { describeReviewError, isConflict } from './reviewErrors';

describe('review conflict handling', () => {
  it('recognises a 409 from a competing reviewer', () => {
    const err = { response: { status: 409, data: { detail: 'This document is already being reviewed by another user.' } } };
    expect(isConflict(err)).toBe(true);
    expect(describeReviewError(err)).toMatch(/another user/);
  });

  it('falls back to a generic message for unknown errors', () => {
    expect(isConflict(new Error('network'))).toBe(false);
    expect(describeReviewError(new Error('network'), 'Could not claim')).toBe('Could not claim');
  });

  it('flattens validation error lists', () => {
    const err = { response: { status: 422, data: { detail: [{ msg: 'field required' }] } } };
    expect(describeReviewError(err)).toBe('field required');
  });
});
