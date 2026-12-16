import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import DocumentsPage from '../DocumentsPage';
import { AuthContext } from '../../../contexts/useAuth';
import { ToastProvider, TooltipProvider } from '../../../design-system';
import * as api from '../../../api';

vi.mock('../../../api', () => ({
  fetchDocuments: vi.fn(),
  uploadDocuments: vi.fn(),
  reprocessDocument: vi.fn(),
  deleteDocument: vi.fn(),
  fetchUploadLogs: vi.fn(),
  fetchDocumentFields: vi.fn(),
  fetchDocumentPageBlob: vi.fn(),
  getDocumentFileUrl: vi.fn((id) => `/api/v1/documents/${id}/file`),
}));

const doc = (id, status, extra = {}) => ({
  document_id: id, filename: `${id}.png`, status, uploaded_at: '2026-12-16T09:00:00', filetype: 'png', raw_uri: `u/${id}.png`,
  document_type: 'discharge_summary', patient_id: 'p1', patient_name: 'Daniel Reyes', pending_fields: 0, ...extra,
});

const DOCS = [
  doc('verify', 'extracted', { pending_fields: 3 }),
  doc('orphan', 'unlinked', { patient_id: null, patient_name: null }),
  doc('broken', 'failed', { rejection_reason: 'The scan is too blurred to read.' }),
  doc('done', 'committed'),
];

const renderPage = (role = 'nurse') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>
      <AuthContext.Provider value={{ user: { id: 'u1', role, email: 'u@h.org' } }}>
        <TooltipProvider><ToastProvider><DocumentsPage /></ToastProvider></TooltipProvider>
      </AuthContext.Provider>
    </MemoryRouter>
  </QueryClientProvider>,
);

const row = (name) => screen.getByRole('button', { name }).closest('tr');

describe('DocumentsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:page');
    globalThis.URL.revokeObjectURL = vi.fn();
    api.fetchDocuments.mockResolvedValue(DOCS);
    api.fetchDocumentPageBlob.mockResolvedValue(new Blob(['x'], { type: 'image/jpeg' }));
    api.fetchDocumentFields.mockResolvedValue({ field_records: [
      { field_id: 'f1', field_name: 'medications', raw_value: [{ medication_name: 'Metformin' }], verification_status: 'human_verified' },
      { field_id: 'f2', field_name: 'vitals', raw_value: { blood_pressure: '142/88' }, verification_status: 'pending' },
    ] });
  });

  it('shows where each document is and what a person must do next', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'verify.png' });
    expect(within(row('verify.png')).getByRole('link', { name: 'Verify' })).toHaveAttribute('href', '/verify?documentId=verify');
    expect(within(row('verify.png')).getByText('3 to verify')).toBeInTheDocument();
    expect(within(row('orphan.png')).getByText('Not linked')).toBeInTheDocument();
    expect(within(row('orphan.png')).getByRole('link', { name: 'Link patient' })).toBeInTheDocument();
    expect(within(row('done.png')).getByText('Added to record')).toBeInTheDocument();
    expect(within(row('done.png')).getByRole('link', { name: 'Daniel Reyes' })).toHaveAttribute('href', '/patients/p1');
  });

  it('filters to the documents that need a person', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'verify.png' });
    fireEvent.click(screen.getByRole('button', { name: /Needs a person/ }));
    expect(screen.getByRole('button', { name: 'orphan.png' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'done.png' })).not.toBeInTheDocument();
  });

  it('processes a failed document again', async () => {
    api.reprocessDocument.mockResolvedValue({ status: 'QUEUED' });
    renderPage();
    await screen.findByRole('button', { name: 'broken.png' });
    fireEvent.click(within(row('broken.png')).getByRole('button', { name: /Process again/ }));
    await waitFor(() => expect(api.reprocessDocument).toHaveBeenCalledWith('broken'));
    expect(await screen.findByText('broken.png is being processed again')).toBeInTheDocument();
  });

  it('explains a wrong file before sending, sends only good ones, and reports refusals per file', async () => {
    api.uploadDocuments.mockResolvedValue({ accepted_count: 1, rejected: [{ filename: 'odd.pdf', reason: 'The PDF is damaged.' }] });
    renderPage();
    await screen.findByRole('button', { name: 'verify.png' });
    const input = document.querySelector('input[type="file"]');
    const good = new File(['x'], 'scan.pdf', { type: 'application/pdf' });
    const bad = new File(['x'], 'notes.docx', { type: 'application/msword' });
    fireEvent.change(input, { target: { files: [good, bad] } });
    expect(screen.getByText(/\.docx files cannot be processed/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Upload 1 file' }));
    await waitFor(() => expect(api.uploadDocuments).toHaveBeenCalledWith([good]));
    expect(await screen.findByText('1 document uploaded')).toBeInTheDocument();
    expect(screen.getByText(/was refused: The PDF is damaged/)).toBeInTheDocument();
  });

  it('explains the upload rate limit', async () => {
    api.uploadDocuments.mockRejectedValue({ response: { status: 429 } });
    renderPage();
    await screen.findByRole('button', { name: 'verify.png' });
    fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] } });
    fireEvent.click(screen.getByRole('button', { name: 'Upload 1 file' }));
    expect(await screen.findByText(/Too many uploads in a minute/)).toBeInTheDocument();
  });

  it('opens a document with what was read and its verification state', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'broken.png' }));
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByText('The scan is too blurred to read.')).toBeInTheDocument();
    expect(await within(sheet).findByText('Metformin')).toBeInTheDocument();
    expect(within(sheet).getByText('Verified')).toBeInTheDocument();
    expect(within(sheet).getByText('To verify')).toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  });

  it('lets an admin delete, after confirming, and see refused uploads', async () => {
    api.deleteDocument.mockResolvedValue({});
    api.fetchUploadLogs.mockResolvedValue([{ id: 1, filename: 'virus.exe', timestamp: '2026-12-16T08:00:00', reason: 'Unsupported file type', status: 'REJECTED' }]);
    renderPage('hospital_admin');
    fireEvent.click(await screen.findByRole('button', { name: 'done.png' }));
    fireEvent.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Delete' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete document' }));
    await waitFor(() => expect(api.deleteDocument).toHaveBeenCalledWith('done'));

    fireEvent.click(screen.getByRole('button', { name: 'Refused uploads' }));
    expect(await screen.findByText('Unsupported file type')).toBeInTheDocument();
  });
});
