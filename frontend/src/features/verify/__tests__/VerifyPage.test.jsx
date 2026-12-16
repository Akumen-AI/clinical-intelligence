import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import VerifyPage from '../VerifyPage';
import { AuthContext } from '../../../contexts/useAuth';
import { ToastProvider, TooltipProvider } from '../../../design-system';
import * as api from '../../../api';

vi.mock('../../../api', () => ({
  fetchAllPendingReviews: vi.fn(),
  fetchReviewContext: vi.fn(),
  fetchReviewImageBlob: vi.fn(),
  fetchDocumentFileBlob: vi.fn(),
  claimDocumentReview: vi.fn(),
  releaseDocumentReview: vi.fn(),
  releaseDocumentReviewOnExit: vi.fn(),
  submitReviewAction: vi.fn(),
  fetchThresholdConfig: vi.fn(),
  getDocumentFileUrl: vi.fn(() => '/api/v1/documents/d1/file'),
  fetchPatients: vi.fn(),
  createPatient: vi.fn(),
  fetchNextMrn: vi.fn(),
  fetchDocuments: vi.fn(),
}));

const NOW = new Date().toISOString();
const item = (id, field, value, confidence = 0.6, extra = {}) => ({
  id, document_id: 'd1', document_filename: 'discharge.pdf', field_name: field, extracted_value: value,
  confidence_score: confidence, status: 'PENDING', created_at: NOW, claimed_by: null, claimed_at: null, version: 1, ...extra,
});

const MEDS = item('m', 'medications', JSON.stringify([{ medication_name: 'Metformin', dosage: '500mg', frequency: 'BD' }]), 0.72);
const VITALS = item('v', 'vitals', JSON.stringify({ blood_pressure: '142/88' }), 0.75);
const LABS = item('l', 'lab_results', JSON.stringify([{ test_name: 'HbA1c', value: '8.1', unit: '%' }]), 0.4);

const renderVerify = ({ items, role = 'nurse', url = '/verify?documentId=d1' } = {}) => {
  api.fetchAllPendingReviews.mockResolvedValue({ items, total: items.length });
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}>
        <AuthContext.Provider value={{ user: { id: 'me', role, email: 'n@h.org' } }}>
          <TooltipProvider>
            <ToastProvider>
              <VerifyPage />
            </ToastProvider>
          </TooltipProvider>
        </AuthContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

const list = () => screen.findByRole('listbox', { name: 'Fields to verify' });
const option = (name) => screen.getAllByRole('option').find((o) => o.textContent.includes(name));

describe('VerifyPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:page');
    globalThis.URL.revokeObjectURL = vi.fn();
    api.fetchReviewContext.mockImplementation(async (id) => ({ id, bounding_box: { x: 0.1, y: 0.2, width: 0.5, height: 0.1 } }));
    api.fetchReviewImageBlob.mockResolvedValue(new Blob(['x'], { type: 'image/jpeg' }));
    api.claimDocumentReview.mockResolvedValue({ claimed: 3 });
    api.releaseDocumentReview.mockResolvedValue({});
    api.submitReviewAction.mockResolvedValue({});
    api.fetchThresholdConfig.mockResolvedValue({ threshold: 0.8 });
    api.fetchPatients.mockResolvedValue([]);
  });

  it('claims the document and shows its fields grouped, with bands instead of decimals', async () => {
    renderVerify({ items: [MEDS, VITALS, LABS] });
    await list();
    expect(api.claimDocumentReview).toHaveBeenCalledWith('d1');
    expect(option('Medications')).toBeTruthy();
    expect(screen.getByText('Metformin · 500mg · BD')).toBeInTheDocument();
    expect(within(option('Lab results')).getByText('Low')).toBeInTheDocument();
    expect(screen.queryByText(/0\.4|40%/)).not.toBeInTheDocument();
    expect(await screen.findByText('Reserved for you while it is open', { exact: false })).toBeInTheDocument();
  });

  it('confirms with Enter and undoes before anything is sent', async () => {
    renderVerify({ items: [MEDS, VITALS] });
    const box = await list();
    await screen.findByRole('button', { name: 'Confirm Enter' });
    box.focus();
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(within(option('Medications')).getByText('Confirmed')).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('region', { name: 'Notifications' })).getByRole('button', { name: 'Undo' }));
    expect(within(option('Medications')).queryByText('Confirmed')).not.toBeInTheDocument();
    expect(api.submitReviewAction).not.toHaveBeenCalled();
  });

  it('Space never decides anything', async () => {
    renderVerify({ items: [MEDS] });
    const box = await list();
    await screen.findByRole('button', { name: 'Confirm Enter' });
    fireEvent.keyDown(box, { key: ' ' });
    expect(within(option('Medications')).queryByText('Confirmed')).not.toBeInTheDocument();
  });

  it('moves with J/K and rejects with a reason', async () => {
    renderVerify({ items: [MEDS, VITALS] });
    const box = await list();
    await screen.findByRole('button', { name: 'Confirm Enter' });
    const first = box.getAttribute('aria-activedescendant');
    fireEvent.keyDown(box, { key: 'j' });
    expect(box.getAttribute('aria-activedescendant')).not.toBe(first);
    fireEvent.keyDown(box, { key: 'r' });
    fireEvent.click(screen.getByRole('button', { name: 'Illegible' }));
    expect(screen.getByText('Rejected: Illegible')).toBeInTheDocument();
  });

  it('corrects a medication with a structured form, not JSON', async () => {
    renderVerify({ items: [MEDS] });
    const box = await list();
    await screen.findByRole('button', { name: 'Confirm Enter' });
    fireEvent.keyDown(box, { key: 'e' });
    const drug = await screen.findByLabelText('Drug');
    expect(drug).toHaveValue('Metformin');
    fireEvent.change(screen.getByLabelText(/^Dose/), { target: { value: '1000mg' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save and confirm' }));
    expect(await screen.findByText('Corrected')).toBeInTheDocument();
  });

  it('asks for the patient first, compares identities, then unlocks the fields', async () => {
    const patient = item('p', 'patient_assignment', JSON.stringify({ name: 'Daniel Reyes', dob: '1958-04-12', patient_id: 'MRN-2006' }), 0.3);
    api.fetchPatients.mockResolvedValue([{ patient_id: 'pid-1', name: 'Daniel Reyes', dob: '1958-04-12', mrn: 'MRN-2006' }]);
    renderVerify({ items: [patient, MEDS] });
    expect(await screen.findByRole('heading', { name: 'Who is this document about?' })).toBeInTheDocument();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    const candidate = await screen.findByRole('radio');
    expect(screen.getAllByText('Matches').length).toBe(3);
    fireEvent.click(candidate);
    fireEvent.click(await screen.findByRole('button', { name: 'Link to Daniel Reyes' }));
    expect(await list()).toBeInTheDocument();
    expect(screen.getAllByText('Linked to Daniel Reyes').length).toBeGreaterThan(0);
  });

  it('a document that only needed a patient says so, with no empty field list', async () => {
    const patient = item('p', 'patient_assignment', JSON.stringify({ name: 'Daniel Reyes', dob: '1958-04-12' }), 0.3);
    api.fetchPatients.mockResolvedValue([{ patient_id: 'pid-1', name: 'Daniel Reyes', dob: '1958-04-12', mrn: 'MRN-2006' }]);
    renderVerify({ items: [patient] });
    fireEvent.click(await screen.findByRole('radio'));
    fireEvent.click(await screen.findByRole('button', { name: 'Link to Daniel Reyes' }));
    expect(await screen.findByText('Patient confirmed. Nothing else in this document needs checking.')).toBeInTheDocument();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByText(/none to check/)).toBeInTheDocument();
    expect(screen.getByText(/until then you can undo/)).toBeInTheDocument();
  });

  it('bulk confirm lists the fields and needs an attestation', async () => {
    renderVerify({ items: [MEDS, VITALS, LABS] });
    await list();
    fireEvent.click(await screen.findByRole('button', { name: /Confirm the 2 fields/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Medications')).toBeInTheDocument();
    expect(within(dialog).queryByText('Lab results')).not.toBeInTheDocument();
    const go = within(dialog).getByRole('button', { name: 'Confirm 2 fields' });
    expect(go).toBeDisabled();
    fireEvent.click(within(dialog).getByLabelText(/I have checked each/));
    fireEvent.click(go);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(within(option('Medications')).getByText('Confirmed')).toBeInTheDocument();
    expect(within(option('Vital signs')).getByText('Confirmed')).toBeInTheDocument();
  });

  it('shows the summary and the next document once every field is decided', async () => {
    const other = { ...item('x', 'vitals', '{}'), document_id: 'd2', document_filename: 'labs.pdf' };
    renderVerify({ items: [MEDS, other] });
    const box = await list();
    await screen.findByRole('button', { name: 'Confirm Enter' });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(await screen.findByText('Every field has a decision')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Next document/ })).toHaveAttribute('href', '/verify?documentId=d2');
  });

  it('doctors see the document read-only and never claim it', async () => {
    renderVerify({ items: [MEDS], role: 'doctor' });
    const box = await list();
    expect(screen.getByText('View only. Nurses make verification decisions.')).toBeInTheDocument();
    expect(api.claimDocumentReview).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Confirm Enter' })).not.toBeInTheDocument();
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(within(option('Medications')).queryByText('Confirmed')).not.toBeInTheDocument();
  });

  it('a document someone else holds is read-only for this nurse', async () => {
    api.claimDocumentReview.mockRejectedValue({ response: { status: 409 } });
    renderVerify({ items: [MEDS] });
    expect(await screen.findByText('Someone else is reviewing this document')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm Enter' })).not.toBeInTheDocument();
  });

  it('releases the claim when the reviewer leaves', async () => {
    const view = renderVerify({ items: [MEDS] });
    await screen.findByRole('button', { name: 'Confirm Enter' });
    await act(async () => { view.unmount(); });
    expect(api.releaseDocumentReview).toHaveBeenCalledWith('d1');
  });

  it('releases the hold when the tab closes (React never unmounts then)', async () => {
    renderVerify({ items: [MEDS] });
    await screen.findByRole('button', { name: 'Confirm Enter' });
    window.dispatchEvent(new Event('pagehide'));
    expect(api.releaseDocumentReviewOnExit).toHaveBeenCalledWith('d1');
  });

  it('always shows the queue when no document is open, even if it was hidden before', async () => {
    localStorage.setItem('ci.verify.queue', 'hidden');
    try {
      renderVerify({ items: [MEDS], url: '/verify' });
      expect(await screen.findByRole('complementary', { name: 'Verification queue' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Hide the queue' })).not.toBeInTheDocument();
    } finally {
      localStorage.removeItem('ci.verify.queue');
    }
  });

  it('explains a document with nothing waiting', async () => {
    renderVerify({ items: [MEDS], url: '/verify?documentId=gone' });
    expect(await screen.findByText('Nothing in this document is waiting for review')).toBeInTheDocument();
  });
});
