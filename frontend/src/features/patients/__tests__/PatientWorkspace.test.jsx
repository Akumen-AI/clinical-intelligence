import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import PatientWorkspace from '../PatientWorkspace';
import PatientsPage from '../PatientsPage';
import { AuthContext } from '../../../contexts/useAuth';
import { ToastProvider, TooltipProvider } from '../../../design-system';
import * as api from '../../../api';

vi.mock('../../../api', () => ({
  fetchPatientRecords: vi.fn(),
  fetchTimeline: vi.fn(),
  fetchNotes: vi.fn(),
  fetchContextPanel: vi.fn(),
  saveNote: vi.fn(),
  askPatientQuestion: vi.fn(),
  fetchValueSource: vi.fn(),
  fetchDocumentPageBlob: vi.fn(),
  getDocumentFileUrl: vi.fn((id) => `/api/v1/documents/${id}/file`),
  fetchPatients: vi.fn(),
}));

const RECORDS = {
  patient: { patient_id: 'p1', name: 'Daniel Reyes', dob: '1958-04-12', sex: 'Male', mrn: 'MRN-2006', duplicate_of: null },
  allergies: [{ id: 'a1', allergen: 'Penicillin', reaction: 'Anaphylaxis', severity: 'Severe' }],
  medications: [
    { id: 'm1', raw_text: 'Metformin 500mg twice daily', rxnorm_code: '861007', status: 'active', source_field_id: 'f-med' },
    { id: 'm2', raw_text: 'Gliclazide 80mg', status: 'discontinued', discontinued_reason: 'Hypoglycaemia', source_field_id: 'f-old' },
  ],
  lab_results: [
    { id: 'l1', test_name: 'HbA1c', value_numeric: 7.2, unit: '%', recorded_at: '2025-12-01', source_field_id: 'f-l1' },
    { id: 'l2', test_name: 'HbA1c', value_numeric: 8.1, unit: '%', flag: 'H', recorded_at: '2026-12-06', source_field_id: 'f-l2' },
  ],
  diagnoses: [{ id: 'd1', raw_text: 'Type 2 diabetes mellitus', icd10_code: 'E11.9', source_field_id: 'f-dx' }],
  documents: [{ document_id: 'doc1', filename: 'discharge.png', document_type: 'discharge_summary', uploaded_at: '2026-12-09T10:00:00' }],
};

const renderAt = (url, role = 'doctor') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[url]}>
      <AuthContext.Provider value={{ user: { id: 'u1', role, email: 'u@h.org' } }}>
        <TooltipProvider>
          <ToastProvider>
            <Routes>
              <Route path="/patients" element={<PatientsPage />} />
              <Route path="/patients/:patientId" element={<PatientWorkspace />} />
              <Route path="/patients/:patientId/:tab" element={<PatientWorkspace />} />
            </Routes>
          </ToastProvider>
        </TooltipProvider>
      </AuthContext.Provider>
    </MemoryRouter>
  </QueryClientProvider>,
);

const nav = () => screen.getByRole('navigation', { name: 'Patient record' });

describe('PatientWorkspace', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:page');
    globalThis.URL.revokeObjectURL = vi.fn();
    api.fetchPatientRecords.mockResolvedValue(RECORDS);
    api.fetchDocumentPageBlob.mockResolvedValue(new Blob(['x'], { type: 'image/jpeg' }));
    api.fetchValueSource.mockResolvedValue({
      field_id: 'f-med', field_name: 'medications', value: [{ medication_name: 'Metformin', dosage: '500mg' }], verified_value: null,
      confidence_score: 0.62, verification_status: 'human_verified', bounding_box: { x: 0.1, y: 0.2, width: 0.4, height: 0.1 },
      document_id: 'doc1', filename: 'discharge.png', uploaded_at: '2026-12-09T10:00:00', verified_by: 'rosa@hospital.org', verified_at: '2026-12-09T10:04:00',
    });
  });

  it('keeps identity and allergies in view above the summary', async () => {
    renderAt('/patients/p1');
    expect(await screen.findByRole('heading', { level: 1, name: 'Daniel Reyes' })).toBeInTheDocument();
    expect(screen.getByText('MRN-2006')).toBeInTheDocument();
    const allergies = screen.getByRole('region', { name: 'Allergies' });
    expect(within(allergies).getByText('Penicillin')).toBeInTheDocument();
    expect(screen.getByText('Metformin 500mg twice daily')).toBeInTheDocument();
    expect(screen.getByText('8.1')).toBeInTheDocument();
    expect(screen.getByText('High')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /HbA1c over time: 7.2, 8.1/ })).toBeInTheDocument();
  });

  it('opens where a value came from, and who verified it', async () => {
    renderAt('/patients/p1');
    fireEvent.click(await screen.findByRole('button', { name: 'Source: Source of Metformin 500mg twice daily' }));
    const sheet = await screen.findByRole('dialog');
    expect(api.fetchValueSource).toHaveBeenCalledWith('p1', 'f-med');
    expect(await within(sheet).findByText(/Verified by rosa@hospital.org/)).toBeInTheDocument();
    expect(within(sheet).getByText('Metformin · 500mg')).toBeInTheDocument();
    expect(await within(sheet).findByRole('img', { name: /medications outlined/ })).toBeInTheDocument();
  });

  it('tells "allergies not recorded" apart from "no known allergies"', async () => {
    api.fetchPatientRecords.mockResolvedValue({ ...RECORDS, allergies: [] });
    renderAt('/patients/p1');
    expect(await screen.findByText('Allergies not recorded')).toBeInTheDocument();
  });

  it('sends the old dashboard address to the summary', async () => {
    renderAt('/patients/p1/dashboard');
    expect(await screen.findByText('Active medications')).toBeInTheDocument();
    expect(within(nav()).getByRole('link', { name: 'Summary' })).toHaveAttribute('aria-current', 'page');
  });

  it('hides Ask from nurses and refuses it by address', async () => {
    renderAt('/patients/p1/ask', 'nurse');
    await screen.findByRole('heading', { level: 1, name: 'Daniel Reyes' });
    expect(within(nav()).queryByRole('link', { name: 'Ask' })).not.toBeInTheDocument();
    expect(screen.getByText('This page is not available for your role')).toBeInTheDocument();
  });

  it('shows the timeline by month and filters it by kind', async () => {
    api.fetchTimeline.mockResolvedValue({
      events: [
        { event_id: 'med:1', event_date: '2026-12-09', event_type: 'medication', summary: 'Metformin started', document_id: 'doc1', filename: 'discharge.png', source_field_id: 'f-med', verification_status: 'human_verified' },
        { event_id: 'diag:1', event_date: '2026-06-14', event_type: 'diagnosis', summary: 'Type 2 diabetes', document_id: 'doc1', filename: 'clinic.png', verification_status: 'auto_passed' },
      ],
    });
    renderAt('/patients/p1/timeline');
    expect(await screen.findByText('Metformin started')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Diagnosis' }));
    expect(screen.queryByText('Metformin started')).not.toBeInTheDocument();
    expect(screen.getByText('Type 2 diabetes')).toBeInTheDocument();
  });

  it('explains a note refused for stating a diagnosis, and keeps diagnoses out of the panel', async () => {
    api.fetchNotes.mockResolvedValue([]);
    api.fetchContextPanel.mockResolvedValue({ medications: [{ id: 'm', raw_text: 'Metformin', icd10_code: 'E11.9' }], allergies: [], prior_results: [], history: [] });
    api.saveNote.mockRejectedValue({ response: { status: 422, data: { detail: 'Note rejected by AC-3 compliance check: consistent with diabetes' } } });
    renderAt('/patients/p1/notes', 'nurse');
    expect(await screen.findByText('While you write')).toBeInTheDocument();
    expect(await screen.findByText('Metformin')).toBeInTheDocument();
    expect(screen.queryByText(/E11/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('New note'), { target: { value: 'Findings consistent with diabetes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    expect(await screen.findByText('Notes cannot state a diagnosis')).toBeInTheDocument();
    expect(screen.getByText(/“consistent with diabetes” reads as a diagnostic conclusion/)).toBeInTheDocument();
  });

  it('lists the passages behind an answer, and says so when there are none', async () => {
    api.askPatientQuestion
      .mockResolvedValueOnce({ answer: 'The dose was increased in December.', conversation_id: 'c1', citations: [{ document_id: 'doc1', snippet: 'increase metformin to 500mg BD', document_type: 'Admission note', location: 'Page 2' }] })
      .mockResolvedValueOnce({ answer: 'No information was found.', conversation_id: 'c1', citations: [] });
    renderAt('/patients/p1/ask');
    fireEvent.change(await screen.findByLabelText('Ask about this patient'), { target: { value: 'Why was metformin changed?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByText('The dose was increased in December.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Admission note · Page 2/ }));
    expect(await within(await screen.findByRole('dialog')).findByText('increase metformin to 500mg BD')).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Ask about this patient'), { target: { value: 'Foot exam this year?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByText(/No source found in this patient/)).toBeInTheDocument();
    expect(api.askPatientQuestion).toHaveBeenLastCalledWith('p1', 'Foot exam this year?', 'c1');
  });

  it('says plainly when the user has no access to the patient', async () => {
    api.fetchPatientRecords.mockRejectedValue({ response: { status: 403 } });
    renderAt('/patients/p1');
    expect(await screen.findByText('You do not have access to this patient')).toBeInTheDocument();
  });
});

describe('PatientsPage', () => {
  it('lists patients with links to their records', async () => {
    api.fetchPatients.mockResolvedValue([{ patient_id: 'p1', name: 'Daniel Reyes', mrn: 'MRN-2006', dob: '1958-04-12', sex: 'Male', duplicate_of: 'p9' }]);
    renderAt('/patients');
    const link = await screen.findByRole('link', { name: 'Daniel Reyes' });
    expect(link).toHaveAttribute('href', '/patients/p1');
    expect(screen.getByText('Possible duplicate')).toBeInTheDocument();
  });
});
