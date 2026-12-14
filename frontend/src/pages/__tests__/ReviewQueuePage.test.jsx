import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ReviewQueuePage from '../ReviewQueuePage';
import { AuthContext } from '../../contexts/useAuth';
import * as api from '../../api';

vi.mock('../../api', () => ({
  fetchAllPendingReviews: vi.fn(),
  fetchReviewContext: vi.fn(),
  submitReviewAction: vi.fn(),
  fetchReviewImageBlob: vi.fn(),
  fetchDocumentFileBlob: vi.fn(),
  claimDocumentReview: vi.fn(),
  releaseDocumentReview: vi.fn(),
  approveAllDocumentReviews: vi.fn(),
  default: { post: vi.fn() },
}));

const item = (id, extra = {}) => ({
  id, document_id: 'd1', document_filename: 'discharge.pdf', field_name: id === 'r1' ? 'medications' : 'diagnosis',
  extracted_value: 'x', confidence_score: 0.75, status: 'PENDING', created_at: '2026-12-12T08:00:00',
  claimed_by: null, claimed_at: null, version: 1, ...extra,
});

const renderPage = ({ role = 'nurse', url = '/review' } = {}) => render(
  <MemoryRouter initialEntries={[url]}>
    <AuthContext.Provider value={{ user: { id: 'me', role } }}>
      <ReviewQueuePage />
    </AuthContext.Provider>
  </MemoryRouter>
);

describe('ReviewQueuePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:x');
    globalThis.URL.revokeObjectURL = vi.fn();
    api.fetchReviewContext.mockResolvedValue({ ...item('r1'), bounding_box: null });
    api.fetchReviewImageBlob.mockResolvedValue(new Blob());
  });

  it('shows documents locked by another reviewer', async () => {
    api.fetchAllPendingReviews.mockResolvedValue({
      items: [item('r1', { claimed_by: 'someone-else', claimed_at: new Date().toISOString() })], total: 1,
    });
    renderPage();
    expect(await screen.findByText('discharge.pdf')).toBeInTheDocument();
    expect(screen.getByTestId('claimed-badge')).toHaveTextContent('another user');
  });

  it('a 409 on claim reloads the queue instead of entering review', async () => {
    api.fetchAllPendingReviews.mockResolvedValue({ items: [item('r1')], total: 1 });
    api.claimDocumentReview.mockRejectedValue({ response: { status: 409, data: { detail: 'This document is already being reviewed by another user.' } } });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Start Review' }));
    await waitFor(() => expect(api.fetchAllPendingReviews).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/already being reviewed/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start Review' })).toBeInTheDocument();
  });

  it('bulk-approves confident fields after claiming', async () => {
    api.fetchAllPendingReviews.mockResolvedValue({ items: [item('r1'), item('r2', { confidence_score: 0.4 })], total: 2 });
    api.claimDocumentReview.mockResolvedValue({ claimed: 2 });
    api.approveAllDocumentReviews.mockResolvedValue({ approved: [{ id: 'r1' }], skipped: [{ id: 'r2', reason: 'below' }] });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Start Review' }));
    fireEvent.click(await screen.findByRole('button', { name: /Approve all fields with confidence/ }));
    await waitFor(() => expect(api.approveAllDocumentReviews).toHaveBeenCalledWith('d1', 0.7));
    expect(await screen.findByText(/Approved 1 field\(s\), 1 left for review/)).toBeInTheDocument();
  });

  it('space never approves a field; the A key does', async () => {
    api.fetchAllPendingReviews.mockResolvedValue({ items: [item('r1')], total: 1 });
    api.claimDocumentReview.mockResolvedValue({ claimed: 1 });
    api.submitReviewAction.mockResolvedValue({});
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Start Review' }));
    await screen.findByRole('button', { name: /Accept/ });
    fireEvent.keyDown(window, { key: ' ' });
    expect(api.submitReviewAction).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'a' });
    await waitFor(() => expect(api.submitReviewAction).toHaveBeenCalledWith('r1', 'approve', null, 'reviewer-ui'));
  });

  it('doctors view a document read-only, without claiming it', async () => {
    api.fetchAllPendingReviews.mockResolvedValue({ items: [item('r1')], total: 1 });
    renderPage({ role: 'doctor' });
    fireEvent.click(await screen.findByRole('button', { name: 'View' }));
    expect(await screen.findByText(/View only/)).toBeInTheDocument();
    expect(api.claimDocumentReview).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /Accept/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Approve all fields/ })).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'a' });
    expect(api.submitReviewAction).not.toHaveBeenCalled();
  });

  it('a document opened from Intake is listed first and marked', async () => {
    api.fetchAllPendingReviews.mockResolvedValue({
      items: [item('r1'), item('r2', { document_id: 'd2', document_filename: 'labs.pdf' })], total: 2,
    });
    renderPage({ url: '/review?documentId=d2' });
    expect(await screen.findByText('Opened from Intake')).toBeInTheDocument();
    const names = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(names[0]).toContain('labs.pdf');
  });

  it('explains when a document opened from Intake has nothing to review', async () => {
    api.fetchAllPendingReviews.mockResolvedValue({ items: [item('r1')], total: 1 });
    renderPage({ url: '/review?documentId=gone' });
    expect(await screen.findByText(/nothing waiting for review/)).toBeInTheDocument();
  });
});
