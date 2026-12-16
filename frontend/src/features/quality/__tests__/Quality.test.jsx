import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import DuplicatesPage from '../DuplicatesPage';
import CompletenessPage from '../CompletenessPage';
import { AuthContext } from '../../../contexts/useAuth';
import { ToastProvider, TooltipProvider } from '../../../design-system';
import * as api from '../../../api';
import apiClient from '../../../api/client';

vi.mock('../../../api', () => ({
  fetchDuplicates: vi.fn(),
  fetchDuplicate: vi.fn(),
  mergeDuplicate: vi.fn(),
  ignoreDuplicate: vi.fn(),
  scanDuplicates: vi.fn(),
  fetchChecklists: vi.fn(),
  fetchCompletenessOverview: vi.fn(),
  setCompletenessEnabled: vi.fn(),
}));
vi.mock('../../../api/client', () => ({ default: { get: vi.fn() } }));

const wrap = (ui, role = 'hospital_admin') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>
      <AuthContext.Provider value={{ user: { id: 'u1', role, email: 'u@h.org' } }}>
        <TooltipProvider><ToastProvider>{ui}</ToastProvider></TooltipProvider>
      </AuthContext.Provider>
    </MemoryRouter>
  </QueryClientProvider>,
);

const A = { patient_id: 'pa', name: 'Maria Lopez', mrn: 'MRN700001', dob: '1970-02-03', sex: 'F' };
const B = { patient_id: 'pb', name: 'Maria Lopes', mrn: 'MRN700999', dob: '1970-02-03', sex: 'F' };
const FLAG = {
  id: 'f1', patient_a_id: 'pa', patient_b_id: 'pb', similarity_score: 0.93, match_reasons: ['name', 'dob'],
  status: 'pending', flagged_at: '2026-12-01T10:00:00Z', patient_a: A, patient_b: B,
};
const DETAIL = {
  ...FLAG,
  patient_a: { ...A, records: { documents: 2 } },
  patient_b: { ...B, records: { documents: 1, medications: 2 } },
  comparison: { name: 'similar', dob: 'same', sex: 'same', mrn: 'similar' },
};

describe('DuplicatesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.fetchDuplicates.mockResolvedValue([FLAG]);
    api.fetchDuplicate.mockResolvedValue(DETAIL);
  });

  it('compares the first pair side by side', async () => {
    wrap(<DuplicatesPage />);
    const table = await screen.findByRole('table', { name: 'The two records compared' });
    const dob = within(table).getByRole('row', { name: /Date of birth/ });
    expect(dob).toHaveTextContent('Same');
    expect(within(table).getByRole('row', { name: /^Name/ })).toHaveTextContent('Similar');
    expect(screen.getByRole('tab', { name: 'To review (1)' })).toBeInTheDocument();
    expect(screen.getAllByText('Strong match').length).toBeGreaterThan(0);
  });

  it('merges only after the reviewer attests, and says what moves', async () => {
    api.mergeDuplicate.mockResolvedValue({ status: 'success' });
    wrap(<DuplicatesPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Merge…' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('radio', { name: /Record B/ }));
    expect(within(dialog).getByText(/Moves 2 documents from Maria Lopez into Maria Lopes/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Diagnoses are never moved automatically/)).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: 'Merge into Maria Lopes' });
    expect(confirm).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /same person/ }));
    fireEvent.click(confirm);
    await waitFor(() => expect(api.mergeDuplicate).toHaveBeenCalledWith('f1', 'pb'));
  });

  it('keeps both records only with a reason', async () => {
    api.ignoreDuplicate.mockResolvedValue({ ...FLAG, status: 'ignored' });
    wrap(<DuplicatesPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Not the same person' }));
    const dialog = await screen.findByRole('dialog');
    const save = within(dialog).getByRole('button', { name: 'Keep both' });
    expect(save).toBeDisabled();
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Twins' } });
    fireEvent.click(save);
    await waitFor(() => expect(api.ignoreDuplicate).toHaveBeenCalledWith('f1', 'Twins'));
  });

  it('shows a conflict from the server instead of failing silently', async () => {
    api.ignoreDuplicate.mockRejectedValue({ response: { status: 409, data: { detail: 'This pair was already merged.' } } });
    wrap(<DuplicatesPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Not the same person' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Twins' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep both' }));
    expect(await within(dialog).findByText('This pair was already merged.')).toBeInTheDocument();
  });

  it('says when there is nothing to review', async () => {
    api.fetchDuplicates.mockResolvedValue([]);
    wrap(<DuplicatesPage />);
    expect(await screen.findByText('No pairs to review')).toBeInTheDocument();
  });
});

const OVERVIEW = {
  department: 'Cardiology', complaint_type: 'general', enabled: true, patients_checked: 2, truncated: false,
  patients: [
    { patient_id: 'p1', name: 'Ann Lee', mrn: 'M1', total_required: 5, total_documented: 3, missing_fields: ['Onset date', 'Duration'] },
    { patient_id: 'p2', name: 'Bo Chan', mrn: 'M2', total_required: 5, total_documented: 5, missing_fields: [] },
  ],
  missing_by_field: [{ label: 'Onset date', count: 1 }, { label: 'Duration', count: 1 }],
};

describe('CompletenessPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiClient.get.mockResolvedValue({ data: { departments: ['Cardiology'], can_view_all: true } });
    api.fetchChecklists.mockResolvedValue([{ id: 'general', label: 'General', fields: ['Onset date', 'Duration', 'Known allergies', 'Current medications', 'Vaccination history'] }]);
    api.fetchCompletenessOverview.mockResolvedValue(OVERVIEW);
  });

  it('lists what is not yet documented, per patient', async () => {
    wrap(<CompletenessPage />);
    expect(await screen.findByRole('link', { name: 'Ann Lee' })).toHaveAttribute('href', '/patients/p1');
    expect(api.fetchCompletenessOverview).toHaveBeenCalledWith('Cardiology', 'general');
    const row = screen.getByRole('row', { name: /Ann Lee/ });
    expect(row).toHaveTextContent('3 of 5');
    expect(row).toHaveTextContent('Onset date');
    expect(screen.getByRole('row', { name: /Bo Chan/ })).toHaveTextContent('Complete');
    expect(screen.getByText('80%')).toBeInTheDocument();
  });

  it('does not link patients for roles that cannot open them', async () => {
    wrap(<CompletenessPage />, 'department_head');
    expect(await screen.findByText('Ann Lee')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Ann Lee' })).not.toBeInTheDocument();
  });

  it('turns gap flagging off for the department', async () => {
    api.setCompletenessEnabled.mockResolvedValue({ department: 'Cardiology', enabled: false });
    wrap(<CompletenessPage />);
    const toggle = await screen.findByRole('checkbox', { name: /Flag gaps for Cardiology/ });
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    await waitFor(() => expect(api.setCompletenessEnabled).toHaveBeenCalledWith('Cardiology', false));
  });

  it('explains when flagging is off', async () => {
    api.fetchCompletenessOverview.mockResolvedValue({ ...OVERVIEW, enabled: false, patients: [], missing_by_field: [], patients_checked: 0 });
    wrap(<CompletenessPage />);
    expect(await screen.findByText('Gap flagging is off for Cardiology')).toBeInTheDocument();
  });
});
