import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AuditLogPage from '../AuditLogPage';
import CorrectionsPage from '../CorrectionsPage';
import UploadLogPage from '../UploadLogPage';
import { ToastProvider, TooltipProvider } from '../../../design-system';
import * as api from '../../../api';

vi.mock('../../../api', () => ({
  fetchAuditEvents: vi.fn(),
  fetchAuditActions: vi.fn(),
  fetchAuditActors: vi.fn(),
  fetchCorrections: vi.fn(),
  fetchCorrectionSummary: vi.fn(),
  exportCorrectionsForRetraining: vi.fn(),
  fetchUploadLogs: vi.fn(),
}));

const wrap = (ui) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><TooltipProvider><ToastProvider>{ui}</ToastProvider></TooltipProvider></MemoryRouter>
  </QueryClientProvider>,
);

const event = (i, extra = {}) => ({
  log_id: `l${i}`, actor_user_id: 'u1', action_type: 'patient_merge', target_entity: `patient:p${i}`, patient_id: `p${i}`,
  rationale: 'Merged duplicate', timestamp: '2026-12-01T10:00:00Z', outcome: null, correlation_id: 'req-1',
  context: { document_id: 'd1', fields: ['a'] }, actor_email: 'admin@h.org', actor_role: 'hospital_admin', ...extra,
});

describe('AuditLogPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.fetchAuditActions.mockResolvedValue(['patient_merge', 'rag_query']);
    api.fetchAuditActors.mockResolvedValue([{ user_id: 'u1', email: 'admin@h.org', role: 'hospital_admin' }]);
    api.fetchAuditEvents.mockResolvedValue([event(1)]);
  });

  it('names who acted and opens the full event', async () => {
    wrap(<AuditLogPage />);
    expect(await screen.findByText('admin@h.org · Hospital admin')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Patient merge' }));
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByText('Merged duplicate')).toBeInTheDocument();
    expect(within(sheet).getByText('Document ID')).toBeInTheDocument();
    expect(within(sheet).getByText('["a"]')).toBeInTheDocument();
  });

  it('filters by action and date, from the newest page', async () => {
    wrap(<AuditLogPage />);
    await screen.findByText('admin@h.org · Hospital admin');
    fireEvent.change(screen.getByRole('combobox', { name: 'What happened' }), { target: { value: 'rag_query' } });
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-01' } });
    await waitFor(() => expect(api.fetchAuditEvents).toHaveBeenLastCalledWith(expect.objectContaining({
      action_type: 'rag_query', start_date: '2026-12-01T00:00:00', skip: 0, limit: 51,
    })));
  });

  it('pages to older events when there are more', async () => {
    api.fetchAuditEvents.mockResolvedValue(Array.from({ length: 51 }, (_, i) => event(i)));
    wrap(<AuditLogPage />);
    const older = await screen.findByRole('button', { name: 'Older' });
    fireEvent.click(older);
    await waitFor(() => expect(api.fetchAuditEvents).toHaveBeenLastCalledWith(expect.objectContaining({ skip: 50 })));
  });
});

const correction = (extra) => ({
  id: 'c1', document_id: 'd1', field_name: 'medication', action: 'edit', confidence_score: 0.6, reviewer_id: 'r1',
  reviewer_email: 'nurse@h.org', reviewer_role: 'nurse', reviewed_at: '2026-12-01T10:00:00Z', retraining_exported: false,
  export_batch_id: null, value_changed: true, values_visible: false, before_value: null, after_value: null, notes: null, ...extra,
});

describe('CorrectionsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.fetchCorrectionSummary.mockResolvedValue({ total: 3, accepted: 1, edited: 1, rejected: 1, not_exported: 3 });
  });

  it('hides clinical values from roles without patient access, and says so', async () => {
    api.fetchCorrections.mockResolvedValue([correction()]);
    wrap(<CorrectionsPage />);
    expect(await screen.findByText('Value changed')).toBeInTheDocument();
    expect(screen.getByText('Clinical values are hidden for your role')).toBeInTheDocument();
    expect(screen.getByText('nurse@h.org · Nurse')).toBeInTheDocument();
  });

  it('shows the change when values are visible', async () => {
    api.fetchCorrections.mockResolvedValue([correction({ values_visible: true, before_value: 'Metfromin', after_value: 'Metformin' })]);
    wrap(<CorrectionsPage />);
    expect(await screen.findByText('Metformin')).toBeInTheDocument();
    expect(screen.getByText('Metfromin')).toBeInTheDocument();
    expect(screen.queryByText('Clinical values are hidden for your role')).not.toBeInTheDocument();
  });

  it('exports corrections for retraining after explaining what is shared', async () => {
    api.fetchCorrections.mockResolvedValue([correction()]);
    api.exportCorrectionsForRetraining.mockResolvedValue({ batch_id: 'batch_1', exported_count: 3, rows: [] });
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:x');
    globalThis.URL.revokeObjectURL = vi.fn();
    wrap(<CorrectionsPage />);
    const button = await screen.findByRole('button', { name: 'Export for retraining' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/one-way fingerprint/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Export and download' }));
    await waitFor(() => expect(api.exportCorrectionsForRetraining).toHaveBeenCalled());
    expect(await screen.findByText('3 corrections exported')).toBeInTheDocument();
  });
});

describe('UploadLogPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.fetchUploadLogs.mockResolvedValue([
      { id: 1, filename: 'scan.pdf', timestamp: '2026-12-01T10:00:00Z', status: 'ACCEPTED', reason: null, client_ip: '10.0.0.4', http_status: 201 },
      { id: 2, filename: 'virus.exe', timestamp: '2026-12-01T09:00:00Z', status: 'REJECTED', reason: 'File type not allowed', client_ip: '10.0.0.4', http_status: 415 },
    ]);
  });

  it('shows accepted and refused uploads with the reason, and filters on the server', async () => {
    wrap(<UploadLogPage />);
    expect(await screen.findByRole('row', { name: /virus\.exe/ })).toHaveTextContent('Refused');
    expect(screen.getByRole('row', { name: /virus\.exe/ })).toHaveTextContent('File type not allowed');
    expect(screen.getByRole('row', { name: /scan\.pdf/ })).toHaveTextContent('Accepted');
    fireEvent.change(screen.getByRole('combobox', { name: 'Result' }), { target: { value: 'REJECTED' } });
    await waitFor(() => expect(api.fetchUploadLogs).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'REJECTED', skip: 0 })));
  });
});
