import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import useDecisions, { UNDO_MS } from './useDecisions';
import { submitReviewAction } from '../../api';

vi.mock('../../api', () => ({ submitReviewAction: vi.fn() }));

const flushPromises = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

describe('useDecisions', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    submitReviewAction.mockReset().mockResolvedValue({});
  });
  afterEach(() => vi.useRealTimers());

  it('holds a decision for the undo window, then sends it', async () => {
    const onSaved = vi.fn();
    const { result } = renderHook(() => useDecisions({ onSaved }));
    act(() => result.current.decide('r1', { action: 'approve', label: 'Medications' }));
    expect(result.current.decisions.r1.status).toBe('pending');
    act(() => { vi.advanceTimersByTime(UNDO_MS - 1); });
    expect(submitReviewAction).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    await flushPromises();
    expect(submitReviewAction).toHaveBeenCalledWith('r1', 'approve', null, null);
    expect(result.current.decisions.r1.status).toBe('saved');
    expect(onSaved).toHaveBeenCalledWith('r1', expect.objectContaining({ action: 'approve' }));
  });

  it('undo inside the window means nothing is sent', () => {
    const { result } = renderHook(() => useDecisions());
    act(() => result.current.decide('r1', { action: 'reject', reason: 'Illegible' }));
    let undone;
    act(() => { undone = result.current.undo('r1'); });
    expect(undone).toEqual(['r1']);
    act(() => { vi.advanceTimersByTime(UNDO_MS * 2); });
    expect(submitReviewAction).not.toHaveBeenCalled();
    expect(result.current.decisions.r1).toBeUndefined();
  });

  it('one undo covers a bulk confirmation', () => {
    const { result } = renderHook(() => useDecisions());
    act(() => result.current.decideMany([{ id: 'a', action: 'approve' }, { id: 'b', action: 'approve' }]));
    act(() => { result.current.undo(['a', 'b']); });
    act(() => { vi.advanceTimersByTime(UNDO_MS); });
    expect(submitReviewAction).not.toHaveBeenCalled();
  });

  it('sends pending decisions at once when the reviewer leaves the document', async () => {
    const { result, unmount } = renderHook(() => useDecisions());
    act(() => result.current.decide('r1', { action: 'approve', correctedValue: '["x"]' }));
    unmount();
    await flushPromises();
    expect(submitReviewAction).toHaveBeenCalledWith('r1', 'approve', '["x"]', null);
  });

  it('a failed save is shown, can be retried, and is never silently lost', async () => {
    submitReviewAction.mockRejectedValueOnce({ response: { status: 409, data: { detail: 'Updated by another reviewer.' } } });
    const { result } = renderHook(() => useDecisions());
    act(() => result.current.decide('r1', { action: 'approve' }));
    act(() => { vi.advanceTimersByTime(UNDO_MS); });
    await flushPromises();
    expect(result.current.decisions.r1).toMatchObject({ status: 'failed' });
    expect(result.current.decisions.r1.error).toBeTruthy();
    act(() => result.current.retry('r1'));
    await flushPromises();
    expect(submitReviewAction).toHaveBeenCalledTimes(2);
    expect(result.current.decisions.r1.status).toBe('saved');
  });

  it('asks before the tab closes with unsent decisions', () => {
    const { result } = renderHook(() => useDecisions());
    act(() => result.current.decide('r1', { action: 'approve' }));
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});
