import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../App';
import ThemeProvider from '../theme/ThemeProvider';
import { AuthContext } from '../../contexts/useAuth';
import { ToastProvider, TooltipProvider } from '../../design-system';

vi.mock('../../api', () => ({
  fetchAllPendingReviews: vi.fn().mockResolvedValue({ items: [], total: 0 }),
  fetchDocuments: vi.fn().mockResolvedValue([]),
  fetchDuplicates: vi.fn().mockResolvedValue([]),
  fetchPatients: vi.fn().mockResolvedValue([]),
  fetchReviewContext: vi.fn(),
  fetchReviewImageBlob: vi.fn(),
  fetchDocumentFileBlob: vi.fn(),
  submitReviewAction: vi.fn(),
  claimDocumentReview: vi.fn(),
  releaseDocumentReview: vi.fn(),
  releaseDocumentReviewOnExit: vi.fn(),
  approveAllDocumentReviews: vi.fn(),
  fetchThresholdConfig: vi.fn().mockResolvedValue({ threshold: 0.8 }),
  getDocumentFileUrl: vi.fn(() => '/file'),
  default: { get: vi.fn(), post: vi.fn() },
}));

vi.mock('../../api/client', () => ({
  default: { get: vi.fn().mockResolvedValue({ data: {} }), post: vi.fn() },
  APP_BASE: '/',
  loginPath: () => '/login',
}));

const renderApp = (url, user = { id: 'u1', email: 'rosa.mendes@hospital.org', role: 'nurse' }) => render(
  <ThemeProvider>
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}>
        <AuthContext.Provider value={{ user, isLoading: false, logout: vi.fn(), login: vi.fn(), refreshUser: vi.fn() }}>
          <TooltipProvider>
            <ToastProvider>
              <App />
            </ToastProvider>
          </TooltipProvider>
        </AuthContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>
  </ThemeProvider>,
);

const railLinks = () => screen.getByRole('navigation', { name: 'Main' }).querySelectorAll('a');

describe('App routing', () => {
  beforeEach(() => localStorage.setItem('ci.rail', 'open'));

  it('lands a signed-in nurse on Home with only nurse sections in the rail', async () => {
    renderApp('/');
    expect(await screen.findByText(/Nothing is waiting for verification/)).toBeInTheDocument();
    expect([...railLinks()].map((a) => a.textContent)).toEqual(['Home', 'Verify', 'Documents', 'Patients', 'Policies']);
  });

  it('lands a department head on Home instead of looping', async () => {
    renderApp('/', { id: 'u2', email: 'head@hospital.org', role: 'department_head' });
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
    expect([...railLinks()].map((a) => a.textContent)).toEqual(['Home', 'Insights', 'Record quality']);
  });

  it('shows "not available" for a page the role may not open', async () => {
    renderApp('/verify', { id: 'u3', email: 'audit@hospital.org', role: 'compliance' });
    expect(await screen.findByText('This page is not available for your role')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Home' })).toHaveAttribute('href', '/home');
  });

  it('redirects old URLs to the new ones, keeping the query', async () => {
    renderApp('/review?documentId=gone');
    expect(await screen.findByText('Nothing in this document is waiting for review')).toBeInTheDocument();
  });

  it('sends a user with a temporary password to change it first', async () => {
    renderApp('/home', { id: 'u4', email: 'new@hospital.org', role: 'nurse', must_change_password: true });
    expect(await screen.findByRole('heading', { name: 'Choose a new password' })).toBeInTheDocument();
  });

  it('sends a signed-out visitor to sign in', async () => {
    renderApp('/home', null);
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('explains an unknown address', async () => {
    renderApp('/no-such-page');
    expect(await screen.findByText('This page does not exist')).toBeInTheDocument();
  });

  it('opens the policy assistant from anywhere with Ctrl+/, for roles that may ask', async () => {
    renderApp('/home');
    await screen.findByText(/Nothing is waiting for verification/);
    fireEvent.keyDown(window, { key: '/', ctrlKey: true });
    expect(await screen.findByRole('dialog', { name: 'Ask about policy' })).toBeInTheDocument();
  });

  it('does not offer the policy assistant to roles that cannot ask', async () => {
    renderApp('/home', { id: 'u5', email: 'audit@hospital.org', role: 'compliance' });
    await screen.findByRole('heading', { level: 1 });
    fireEvent.keyDown(window, { key: '/', ctrlKey: true });
    expect(screen.queryByRole('dialog', { name: 'Ask about policy' })).not.toBeInTheDocument();
  });
});
