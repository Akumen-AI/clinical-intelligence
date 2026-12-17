import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import DashboardsPage from '../DashboardsPage';
import ReportsPage from '../ReportsPage';
import SchedulesPage from '../SchedulesPage';
import { ToastProvider, TooltipProvider } from '../../../design-system';
import * as api from '../../../api';
import apiClient from '../../../api/client';

vi.mock('../../../api', () => ({
  fetchDashboard: vi.fn(),
  exportDashboard: vi.fn(),
  generateReport: vi.fn(),
  runFilteredReport: vi.fn(),
  createReportSchedule: vi.fn(),
  fetchReportSchedules: vi.fn(),
  fetchReportRuns: vi.fn(),
  runReportScheduleNow: vi.fn(),
  updateReportSchedule: vi.fn(),
  deleteReportSchedule: vi.fn(),
  reportRunFileUrl: vi.fn((id) => `/api/v1/reports/runs/${id}/file`),
}));
vi.mock('../../../api/client', () => ({ default: { get: vi.fn() } }));

const wrap = (ui) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><TooltipProvider><ToastProvider>{ui}</ToastProvider></TooltipProvider></MemoryRouter>
  </QueryClientProvider>,
);

const METRICS = {
  metrics: [
    { key: 'admissions', label: 'Admissions', value: 3, unit: 'visits', chart: [{ date: '2026-12-01', value: 1 }, { date: '2026-12-01', value: 1 }, { date: '2026-12-10', value: 1 }] },
    { key: 'occupancy', label: 'Occupancy', value: 12.5, unit: '%', chart: [], capacity: 40, occupied: 5 },
    { key: 'disease_distribution', label: 'Disease Distribution', value: 2, unit: 'diagnoses', chart: [{ name: 'Hypertension', count: 4 }, { name: 'Type 2 diabetes', count: 9 }] },
    { key: 'readmission_rate', label: 'Readmission Rate', value: 0, unit: '%', chart: [] },
    { key: 'average_stay', label: 'Average Stay', value: null, unit: 'days', available: false, note: 'No discharges recorded in this period.' },
  ],
};

describe('DashboardsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.fetchDashboard.mockResolvedValue(METRICS);
  });

  it('shows the whole hospital to admins, with headline figures and charts that have tables', async () => {
    apiClient.get.mockResolvedValue({ data: { departments: ['Cardiology'], can_view_all: true } });
    wrap(<DashboardsPage />);
    expect(await screen.findByText('12.5')).toBeInTheDocument();
    expect(screen.getByText('5 in hospital at the end of the period, of 40 staffed beds')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Whole hospital' })).toBeInTheDocument();
    expect(api.fetchDashboard).toHaveBeenCalledWith(expect.objectContaining({ department: '' }));
    expect(screen.getByText('No discharges recorded in this period.')).toBeInTheDocument();

    const diag = screen.getByRole('region', { name: 'Patients by recorded diagnosis' });
    fireEvent.click(within(diag).getByRole('button', { name: 'table' }));
    const rows = within(diag).getAllByRole('row').map((r) => r.textContent);
    expect(rows).toEqual(expect.arrayContaining([expect.stringContaining('Type 2 diabetes9')]));
  });

  it('keeps a department head inside their own departments', async () => {
    apiClient.get.mockResolvedValue({ data: { departments: ['Neurology', 'Emergency'], can_view_all: false } });
    wrap(<DashboardsPage />);
    await waitFor(() => expect(api.fetchDashboard).toHaveBeenCalledWith(expect.objectContaining({ department: 'Neurology' })));
    expect(screen.queryByRole('option', { name: 'Whole hospital' })).not.toBeInTheDocument();
  });

  it('exports what is on screen', async () => {
    apiClient.get.mockResolvedValue({ data: { departments: [], can_view_all: true } });
    api.exportDashboard.mockResolvedValue(new Blob(['pdf']));
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:x');
    globalThis.URL.revokeObjectURL = vi.fn();
    wrap(<DashboardsPage />);
    await screen.findByText('12.5');
    const exportButton = screen.getByRole('button', { name: 'Export' });
    exportButton.focus();
    fireEvent.keyDown(exportButton, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'CSV' }));
    await waitFor(() => expect(api.exportDashboard).toHaveBeenCalledWith(expect.objectContaining({ format: 'csv', department: '' })));
  });
});

const REPORT = {
  chart: {}, chart_type: 'bar', query_plan: { cohort: 'All Patients' },
  resolved_filters: { diagnosis_contains: 'diabetes', department: 'Cardiology' },
  data: [{ label: 'Cardiology', count: 5 }],
};

describe('ReportsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.generateReport.mockResolvedValue(REPORT);
    api.runFilteredReport.mockResolvedValue({ ...REPORT, resolved_filters: { department: 'Cardiology', group_by: 'month' }, chart_type: 'line', data: [{ label: '2026-11', count: 2 }] });
  });

  const build = async () => {
    wrap(<ReportsPage />);
    fireEvent.change(screen.getByLabelText('What would you like to know?'), { target: { value: 'diabetes in cardiology' } });
    fireEvent.click(screen.getByRole('button', { name: 'Build report' }));
    await screen.findByRole('list', { name: 'Filters' });
  };

  it('shows what it understood as filters, and removing one re-runs without the language model', async () => {
    await build();
    expect(api.generateReport).toHaveBeenCalledWith('diabetes in cardiology');
    const chips = screen.getByRole('list', { name: 'Filters' });
    expect(within(chips).getByText('diabetes')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Diagnosis mentions diabetes' }));
    await waitFor(() => expect(api.runFilteredReport).toHaveBeenCalledWith({ department: 'Cardiology' }, undefined));
    expect(api.generateReport).toHaveBeenCalledTimes(1);
  });

  it('regroups and edits the filters directly', async () => {
    await build();
    fireEvent.change(screen.getByLabelText('Group by'), { target: { value: 'month' } });
    await waitFor(() => expect(api.runFilteredReport).toHaveBeenCalledWith({ diagnosis_contains: 'diabetes', department: 'Cardiology' }, 'month'));
  });

  it('explains the rate limit', async () => {
    api.generateReport.mockRejectedValue({ response: { status: 429 } });
    wrap(<ReportsPage />);
    fireEvent.change(screen.getByLabelText('What would you like to know?'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Build report' }));
    expect(await screen.findByText(/Too many reports in a minute/)).toBeInTheDocument();
  });

  it('saves the report as a weekly schedule by default', async () => {
    api.createReportSchedule.mockResolvedValue({ id: 's1', title: 'diabetes in cardiology' });
    await build();
    fireEvent.click(screen.getByRole('button', { name: 'Save as a schedule' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save schedule' }));
    await waitFor(() => expect(api.createReportSchedule).toHaveBeenCalledWith({
      title: 'diabetes in cardiology', filters: REPORT.resolved_filters, schedule: '0 7 * * 1', output_format: 'pdf',
    }));
  });
});

describe('SchedulesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.fetchReportSchedules.mockResolvedValue([{
      id: 's1', title: 'Weekly diabetes', filters: { diagnosis_contains: 'diabetes' }, schedule: '0 7 * * 1', output_format: 'pdf',
      is_active: true, next_run_at: '2026-12-21T07:00:00Z', failure_state: null,
    }]);
    api.fetchReportRuns.mockResolvedValue([{ id: 'r1', schedule_id: 's1', status: 'success', output_format: 'pdf', row_count: 4, created_at: '2026-12-14T07:00:00Z' }]);
  });

  it('describes each schedule in words with its latest files', async () => {
    wrap(<SchedulesPage />);
    expect(await screen.findByText('Every Monday at 07:00 UTC')).toBeInTheDocument();
    expect(await screen.findByText('Ready')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /PDF/ })).toHaveAttribute('href', '/api/v1/reports/runs/r1/file');
  });

  it('runs now, pauses, and warns that deleting removes past files', async () => {
    api.runReportScheduleNow.mockResolvedValue({});
    api.updateReportSchedule.mockResolvedValue({});
    wrap(<SchedulesPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Run now' }));
    await waitFor(() => expect(api.runReportScheduleNow).toHaveBeenCalledWith('s1'));
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    await waitFor(() => expect(api.updateReportSchedule).toHaveBeenCalledWith('s1', { is_active: false }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete Weekly diabetes' }));
    expect(await screen.findByText(/files from its past runs are deleted too/)).toBeInTheDocument();
  });
});
