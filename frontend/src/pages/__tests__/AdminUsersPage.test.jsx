import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AdminUsersPage from '../AdminUsersPage';
import * as api from '../../api';

vi.mock('../../api', () => ({
  fetchUsers: vi.fn(),
  createUser: vi.fn(),
  updateUser: vi.fn(),
  resetUserPassword: vi.fn(),
  unlockUser: vi.fn(),
  grantPatientAccess: vi.fn(),
  revokePatientAccess: vi.fn(),
  fetchPatients: vi.fn(),
}));

const nurse = {
  id: 'u1', email: 'nurse@example.com', role: 'nurse', is_active: true, patient_access: ['p1'],
  department_access: ['Cardiology'], must_change_password: false, locked_until: null, created_at: '2026-12-01',
};

describe('AdminUsersPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.fetchUsers.mockResolvedValue([nurse]);
  });

  it('lists users with status and patient counts', async () => {
    render(<AdminUsersPage />);
    expect(await screen.findByText('nurse@example.com')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByText('Cardiology')).toBeInTheDocument();
  });

  it('creates a user and shows the temporary password once', async () => {
    api.createUser.mockResolvedValue({
      user: { ...nurse, id: 'u2', email: 'new@example.com', must_change_password: true, patient_access: [] },
      temporary_password: 'Temp-Password-123!',
    });
    render(<AdminUsersPage />);
    await screen.findByText('nurse@example.com');
    fireEvent.change(screen.getByLabelText('New user email'), { target: { value: 'new@example.com' } });
    fireEvent.change(screen.getByLabelText('New user departments'), { target: { value: 'ICU, Cardiology' } });
    fireEvent.click(screen.getByRole('button', { name: /create user/i }));
    await waitFor(() => expect(api.createUser).toHaveBeenCalledWith({
      email: 'new@example.com', role: 'nurse', department_access: ['ICU', 'Cardiology'],
    }));
    expect(await screen.findByTestId('temp-password')).toHaveTextContent('Temp-Password-123!');
    expect(screen.getByText('Pending password change')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByTestId('temp-password')).not.toBeInTheDocument();
  });

  it('grants patient access from a patient search', async () => {
    api.fetchPatients.mockResolvedValue([{ patient_id: 'p2', name: 'Jane Doe', mrn: 'MRN-2' }]);
    api.grantPatientAccess.mockResolvedValue({ ...nurse, patient_access: ['p1', 'p2'] });
    render(<AdminUsersPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByPlaceholderText('Search patient name or MRN'), { target: { value: 'Jane' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search patients' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Grant' }));
    await waitFor(() => expect(api.grantPatientAccess).toHaveBeenCalledWith('u1', 'p2'));
    expect(await screen.findByText('Patient access (2)')).toBeInTheDocument();
  });

  it('shows server errors', async () => {
    api.createUser.mockRejectedValue({ response: { data: { detail: 'A user with this email already exists.' } } });
    render(<AdminUsersPage />);
    await screen.findByText('nurse@example.com');
    fireEvent.change(screen.getByLabelText('New user email'), { target: { value: 'nurse@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: /create user/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('already exists');
  });
});
