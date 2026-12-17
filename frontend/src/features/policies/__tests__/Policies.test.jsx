import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import PoliciesPage from '../PoliciesPage';
import { AuthContext } from '../../../contexts/useAuth';
import { ToastProvider, TooltipProvider } from '../../../design-system';
import * as api from '../../../api';

vi.mock('../../../api', () => ({
  askPolicy: vi.fn(),
  fetchPolicyDocuments: vi.fn(),
  fetchPolicySource: vi.fn(),
  reindexPolicies: vi.fn(),
  uploadPolicyDocuments: vi.fn(),
}));

const DOCS = [
  { filename: 'SOP_Handoff.md', title: 'Patient handoff', size_bytes: 900, modified_at: '2026-12-01T09:00:00Z', sections_indexed: 4 },
  { filename: 'Leave.md', title: 'Staff leave', size_bytes: 400, modified_at: '2026-12-01T09:00:00Z', sections_indexed: 0 },
];

const renderAs = (role) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>
      <AuthContext.Provider value={{ user: { id: 'u1', role, email: 'u@h.org' } }}>
        <TooltipProvider><ToastProvider><PoliciesPage /></ToastProvider></TooltipProvider>
      </AuthContext.Provider>
    </MemoryRouter>
  </QueryClientProvider>,
);

const ask = (text) => {
  fireEvent.change(screen.getByLabelText('Ask about hospital policy'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
};

describe('PoliciesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.fetchPolicyDocuments.mockResolvedValue(DOCS);
    api.fetchPolicySource.mockResolvedValue('# Patient handoff\n\n## Section 1: Purpose\nSafe handoffs.\n\n## Section 4: Required Handoff Content\nUse SBAR.');
  });

  it('answers with the policy and section, and opens the policy at that section', async () => {
    api.askPolicy.mockResolvedValue({
      answer: 'Use the SBAR format.',
      citations: [
        { document_id: 'SOP_Handoff.md', section_heading: 'Section 4: Required Handoff Content' },
        { document_id: 'SOP_Handoff.md', section_heading: 'Section 4: Required Handoff Content' },
      ],
    });
    renderAs('nurse');
    ask('What must a handoff include?');
    expect(await screen.findByText('Use the SBAR format.')).toBeInTheDocument();
    const source = screen.getByRole('button', { name: /SOP Handoff.*Section 4/ });
    expect(screen.getAllByRole('button', { name: /SOP Handoff.*Section 4/ })).toHaveLength(1);
    fireEvent.click(source);
    const sheet = await screen.findByRole('dialog');
    const cited = await within(sheet).findByRole('heading', { name: 'Section 4: Required Handoff Content' });
    expect(cited).toHaveAttribute('data-cited', 'true');
  });

  it('shows each point of an answer as its own list item', async () => {
    api.askPolicy.mockResolvedValue({
      answer: '- Request PTO at least 14 days ahead.\n- Leave over 5 days needs 30 days.',
      citations: [{ document_id: 'Leave.md', section_heading: 'Section 5: Requesting Leave' }],
    });
    renderAs('nurse');
    ask('How much notice do I need for annual leave?');
    const first = await screen.findByText('Request PTO at least 14 days ahead.');
    const items = within(first.closest('ul')).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['Request PTO at least 14 days ahead.', 'Leave over 5 days needs 30 days.']);
  });

  it('says plainly when no policy covers the question, without showing sources', async () => {
    api.askPolicy.mockResolvedValue({
      answer: 'No grounded answer found in the hospital policy index.',
      citations: [{ document_id: 'Leave.md', section_heading: 'Section 1' }],
    });
    renderAs('doctor');
    ask('Can I park in bay 4?');
    expect(await screen.findByText(/No policy covers this/)).toBeInTheDocument();
    expect(screen.queryByText('From')).not.toBeInTheDocument();
  });

  it('shows maintainers the library and index status, without the assistant or policy text', async () => {
    api.reindexPolicies.mockResolvedValue({ uploaded_documents: [], chunks_ingested: 12 });
    renderAs('it');
    expect(await screen.findByText('Patient handoff')).toBeInTheDocument();
    expect(screen.queryByLabelText('Ask about hospital policy')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Patient handoff' })).not.toBeInTheDocument();
    expect(screen.getByText('Not searchable')).toBeInTheDocument();
    expect(screen.getByText(/1 policy is not searchable yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Rebuild index' }));
    await waitFor(() => expect(api.reindexPolicies).toHaveBeenCalled());
  });

  it('asks maintainers to rebuild an index made by an older version', async () => {
    api.fetchPolicyDocuments.mockResolvedValue([{ ...DOCS[0], sections_indexed: 1, index_outdated: true }]);
    renderAs('it');
    expect(await screen.findByText(/1 policy was indexed by an older version as whole documents/)).toBeInTheDocument();
  });

  it('refuses files that cannot be indexed before sending them', async () => {
    renderAs('compliance');
    await screen.findByText('Patient handoff');
    fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File(['x'], 'policy.pdf', { type: 'application/pdf' })] } });
    expect(await screen.findByText(/policy\.pdf: Only \.md or \.txt files/)).toBeInTheDocument();
    expect(api.uploadPolicyDocuments).not.toHaveBeenCalled();
  });
});
