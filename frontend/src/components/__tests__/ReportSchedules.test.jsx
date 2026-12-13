import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ReportSchedules from '../ReportSchedules';
import * as api from '../../api';

vi.mock('../../api', () => ({
  fetchReportSchedules: vi.fn(),
  createReportSchedule: vi.fn(),
  updateReportSchedule: vi.fn(),
  deleteReportSchedule: vi.fn(),
  runReportScheduleNow: vi.fn(),
  fetchReportRuns: vi.fn(),
  reportRunFileUrl: (id) => `/api/v1/reports/runs/${id}/file`,
}));

const schedule = { id: 's1', title: 'Weekly census', schedule: '0 7 * * 1', output_format: 'xlsx', is_active: true,
  next_run_at: '2026-12-14T07:00:00', failure_state: null };

describe('ReportSchedules', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.fetchReportSchedules.mockResolvedValue([schedule]);
    api.fetchReportRuns.mockResolvedValue([{ id: 'r1', schedule_id: 's1', status: 'success', row_count: 4, created_at: '2026-12-07T07:00:00' }]);
  });

  it('lists schedules with a download link for successful runs', async () => {
    render(<ReportSchedules filters={null} />);
    expect(await screen.findByText('Weekly census')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /4 rows/ })).toHaveAttribute('href', '/api/v1/reports/runs/r1/file');
    // No current report → no create form.
    expect(screen.queryByRole('button', { name: 'Schedule this report' })).not.toBeInTheDocument();
  });

  it('schedules the current report with its resolved filters', async () => {
    api.createReportSchedule.mockResolvedValue({});
    render(<ReportSchedules filters={{ department: 'Cardiology' }} defaultTitle="cardiology patients" />);
    fireEvent.change(await screen.findByLabelText('Schedule format'), { target: { value: 'pdf' } });
    fireEvent.click(screen.getByRole('button', { name: 'Schedule this report' }));
    await waitFor(() => expect(api.createReportSchedule).toHaveBeenCalledWith({
      title: 'cardiology patients', filters: { department: 'Cardiology' }, schedule: '0 7 * * 1', output_format: 'pdf',
    }));
  });

  it('runs a schedule now and surfaces server errors', async () => {
    api.runReportScheduleNow.mockRejectedValue({ response: { data: { detail: 'Schedule not found.' } } });
    render(<ReportSchedules filters={null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Run Weekly census now' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Schedule not found.');
  });
});
