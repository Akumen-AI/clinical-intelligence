import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import UsersPage from '../UsersPage';
import ProcessingPage from '../ProcessingPage';
import { ToastProvider, TooltipProvider } from '../../../design-system';
import * as api from '../../../api';
import apiClient from '../../../api/client';

vi.mock('../../../api', () => ({
  fetchUsers: vi.fn(),
  createUser: vi.fn(),
  updateUser: vi.fn(),
  resetUserPassword: vi.fn(),
  unlockUser: vi.fn(),
  grantPatientAccess: vi.fn(),
  revokePatientAccess: vi.fn(),
  fetchPatients: vi.fn(),
  fetchThresholdConfig: vi.fn(),
  updateThresholdConfig: vi.fn(),
  getWatchedFolderConfig: vi.fn(),
  updateWatchedFolderConfig: vi.fn(),
}));
vi.mock('../../../api/client', () => ({ default: { get: vi.fn() } }));

const nurse = {
  id: 'u1', email: 'nurse@example.com', role: 'nurse', is_active: true, patient_access: ['p1'],
  department_access: ['Cardiology'], must_change_password: false, locked_until: null, created_at: '2026-12-01',
};

const wrap = (ui) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><TooltipProvider><ToastProvider>{ui}</ToastProvider></TooltipProvider></MemoryRouter>
  </QueryClientProvider>,
);

describe('UsersPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.fetchUsers.mockResolvedValue([nurse]);
    api.fetchPatients.mockResolvedValue([{ patient_id: 'p1', name: 'Daniel Reyes', mrn: 'MRN-2006' }]);
    apiClient.get.mockResolvedValue({ data: { departments: ['Cardiology', 'Neurology'], can_view_all: true } });
  });

  it('lists users with their status, departments and patient count', async () => {
    wrap(<UsersPage />);
    expect(await screen.findByRole('button', { name: 'nurse@example.com' })).toBeInTheDocument();
    const row = screen.getByRole('button', { name: 'nurse@example.com' }).closest('tr');
    expect(within(row).getByText('Active')).toBeInTheDocument();
    expect(within(row).getByText('Cardiology')).toBeInTheDocument();
  });

  it('creates a user and shows the temporary password once', async () => {
    api.createUser.mockResolvedValue({ user: { ...nurse, id: 'u2', email: 'new@example.com' }, temporary_password: 'Temp-Password-123!' });
    wrap(<UsersPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add user' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Email'), { target: { value: 'new@example.com' } });
    fireEvent.click(await within(dialog).findByLabelText('Neurology'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create user' }));
    await waitFor(() => expect(api.createUser).toHaveBeenCalledWith({ email: 'new@example.com', role: 'nurse', department_access: ['Neurology'] }));
    expect(await screen.findByTestId('temp-password')).toHaveTextContent('Temp-Password-123!');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByTestId('temp-password')).not.toBeInTheDocument());
  });

  it('shows the server reason when a user cannot be created', async () => {
    api.createUser.mockRejectedValue({ response: { data: { detail: 'A user with this email already exists.' } } });
    wrap(<UsersPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add user' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Email'), { target: { value: 'nurse@example.com' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create user' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('already exists');
  });

  it('asks before a change that signs the person out', async () => {
    api.updateUser.mockResolvedValue({ ...nurse, role: 'doctor' });
    wrap(<UsersPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit nurse@example.com' }));
    const sheet = await screen.findByRole('dialog');
    fireEvent.change(within(sheet).getByLabelText('Role'), { target: { value: 'doctor' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save changes' }));
    expect(api.updateUser).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Save and sign them out' }));
    await waitFor(() => expect(api.updateUser).toHaveBeenCalledWith('u1', { role: 'doctor', is_active: true, department_access: ['Cardiology'] }));
  });

  it('gives access to a patient found by search', async () => {
    api.fetchPatients.mockImplementation(async (search) => (search
      ? [{ patient_id: 'p2', name: 'Jane Doe', mrn: 'MRN-2' }]
      : [{ patient_id: 'p1', name: 'Daniel Reyes', mrn: 'MRN-2006' }]));
    api.grantPatientAccess.mockResolvedValue({ ...nurse, patient_access: ['p1', 'p2'] });
    wrap(<UsersPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit nurse@example.com' }));
    const sheet = await screen.findByRole('dialog');
    expect(await within(sheet).findByText('Daniel Reyes')).toBeInTheDocument();
    fireEvent.change(within(sheet).getByLabelText(/Give access to a patient/), { target: { value: 'Jane' } });
    fireEvent.click(await within(sheet).findByRole('button', { name: 'Grant' }));
    await waitFor(() => expect(api.grantPatientAccess).toHaveBeenCalledWith('u1', 'p2'));
  });
});

describe('ProcessingPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.fetchThresholdConfig.mockResolvedValue({ threshold: 0.8, source: 'db' });
    api.updateThresholdConfig.mockResolvedValue({ threshold: 0.75, source: 'db' });
    api.getWatchedFolderConfig.mockResolvedValue({ path: '/var/lib/scanner', source: 'db', poll_interval_seconds: 10 });
    api.updateWatchedFolderConfig.mockResolvedValue({ path: '/srv/scans', source: 'db' });
  });

  it('confirms before lowering the threshold, and explains the effect', async () => {
    wrap(<ProcessingPage />);
    const input = await screen.findByLabelText('Threshold (%)');
    await waitFor(() => expect(input).toHaveValue(80));
    fireEvent.change(input, { target: { value: '75' } });
    expect(screen.getByText(/75–79% confidence will go straight into the record/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(api.updateThresholdConfig).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Lower to 75%' }));
    await waitFor(() => expect(api.updateThresholdConfig).toHaveBeenCalledWith(0.75));
  });

  it('raises the threshold without a warning dialog', async () => {
    wrap(<ProcessingPage />);
    const input = await screen.findByLabelText('Threshold (%)');
    await waitFor(() => expect(input).toHaveValue(80));
    fireEvent.change(input, { target: { value: '85' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.updateThresholdConfig).toHaveBeenCalledWith(0.85));
  });

  it('saves the scanner folder', async () => {
    wrap(<ProcessingPage />);
    const input = await screen.findByLabelText('Folder path on the server');
    await waitFor(() => expect(input).toHaveValue('/var/lib/scanner'));
    fireEvent.change(input, { target: { value: '/srv/scans' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save folder' }));
    await waitFor(() => expect(api.updateWatchedFolderConfig).toHaveBeenCalledWith('/srv/scans'));
  });
});
