import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FileText, RotateCcw } from 'lucide-react';
import { deleteDocument, reprocessDocument } from '../../api';
import { queryKeys, useDocuments, useUploadLogs } from '../../api/queries';
import { useAuth } from '../../contexts/useAuth';
import {
  Badge, Button, Card, DataTable, EmptyState, Field, Input, Notice, PipelineStepper, cx, useToast,
} from '../../design-system';
import { formatDateTime, parseServerDate } from '../../utils/time';
import { STATUS_FILTERS, STEPS, documentTypeLabel, isProcessing, stageOf } from './pipeline';
import UploadPanel from './UploadPanel';
import DocumentSheet from './DocumentSheet';

const describe = (err, fallback) => (typeof err?.response?.data?.detail === 'string' ? err.response.data.detail : fallback);

/**
 * Intake: add documents, watch them move through processing, and act on the ones that need a
 * person (verify, link a patient, process again). The list refreshes itself while anything
 * is still being processed.
 */
export default function DocumentsPage() {
  const { user } = useAuth();
  const isAdmin = String(user?.role).toLowerCase() === 'hospital_admin';
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const docs = useDocuments({ pollWhile: (list) => list.some(isProcessing) });
  const [view, setView] = useState('documents');
  const logs = useUploadLogs({ enabled: isAdmin && view === 'refused' });
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.documents });
  const retry = useMutation({
    mutationFn: (doc) => reprocessDocument(doc.document_id),
    onSuccess: (_, doc) => { toast({ title: `${doc.filename} is being processed again`, tone: 'success' }); refresh(); },
    onError: (err) => toast({ title: 'Could not process again', description: describe(err, 'Try again in a moment.'), tone: 'critical' }),
  });
  const remove = useMutation({
    mutationFn: (doc) => deleteDocument(doc.document_id),
    onSuccess: (_, doc) => { toast({ title: `${doc.filename} deleted` }); setOpenId(null); refresh(); },
    onError: (err) => toast({ title: 'Could not delete', description: describe(err, 'Try again in a moment.'), tone: 'critical' }),
  });

  const all = useMemo(() => docs.data || [], [docs.data]);
  const counts = Object.fromEntries(STATUS_FILTERS.map(([id, , test]) => [id, all.filter((d) => test(stageOf(d))).length]));
  const q = search.trim().toLowerCase();
  const rows = all.filter((d) => STATUS_FILTERS.find(([id]) => id === filter)[2](stageOf(d)))
    .filter((d) => !q || [d.filename, d.patient_name, d.document_type].some((v) => String(v || '').toLowerCase().includes(q)));
  const open = all.find((d) => d.document_id === openId) || null;

  return (
    <div className="mx-auto flex w-full max-w-content flex-col gap-6 px-6 py-8 lg:px-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-title-lg font-semibold">Documents</h1>
        <p className="text-body text-fg-secondary">Add scanned or digital documents and follow them until their values are in the patient record.</p>
      </header>

      <UploadPanel onUploaded={refresh} />

      {isAdmin && (
        <div role="group" aria-label="Show" className="flex gap-1">
          {[['documents', 'Documents'], ['refused', 'Refused uploads']].map(([id, label]) => (
            <Button key={id} size="sm" variant={view === id ? 'primary' : 'secondary'} aria-pressed={view === id} onClick={() => setView(id)}>{label}</Button>
          ))}
        </div>
      )}

      {view === 'documents' && (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-1.5">
              {STATUS_FILTERS.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={filter === id}
                  onClick={() => setFilter(id)}
                  className={cx(
                    'inline-flex h-8 items-center gap-1.5 rounded-sm border px-2.5 text-label transition-colors duration-fast',
                    filter === id ? 'border-accent bg-accent-subtle font-semibold text-accent' : 'border-border-strong text-fg-secondary hover:text-fg',
                  )}
                >
                  {label} <span className="tabular-nums font-normal">{counts[id]}</span>
                </button>
              ))}
            </div>
            <Field label="Search" className="ml-auto w-full max-w-xs">
              <Input type="search" placeholder="File, patient or type" value={search} onChange={(e) => setSearch(e.target.value)} />
            </Field>
          </div>

          {docs.isError && <Notice tone="critical" action={<button type="button" className="font-semibold underline" onClick={() => docs.refetch()}>Retry</button>}>Documents could not be loaded.</Notice>}

          <Card flush>
            <DataTable
              caption="Documents"
              rowKey={(d) => d.document_id}
              loading={docs.isLoading}
              rows={rows}
              density="comfortable"
              initialSort={{ key: 'uploaded_at', dir: 'desc' }}
              columns={[
                {
                  key: 'filename', header: 'Document', sortable: true,
                  render: (d) => (
                    <span className="flex flex-col">
                      <button type="button" onClick={() => setOpenId(d.document_id)} className="truncate text-left font-medium text-accent hover:underline">{d.filename}</button>
                      <span className="text-caption text-fg-tertiary">{documentTypeLabel(d.document_type) || 'Type not known yet'}</span>
                    </span>
                  ),
                },
                {
                  key: 'patient_name', header: 'Patient', sortable: true,
                  render: (d) => {
                    if (d.patient_id) return <Link to={`/patients/${encodeURIComponent(d.patient_id)}`} className="text-fg hover:text-accent">{d.patient_name || 'Patient record'}</Link>;
                    // The patient is matched near the end of processing; until then it is simply not known.
                    return isProcessing(d) ? <span className="text-label text-fg-tertiary">Not known yet</span> : <Badge tone="critical">Not linked</Badge>;
                  },
                },
                {
                  key: 'uploaded_at', header: 'Received', sortable: true,
                  sortValue: (d) => parseServerDate(d.uploaded_at)?.getTime() ?? 0,
                  render: (d) => <span className="whitespace-nowrap text-label">{formatDateTime(d.uploaded_at)}</span>,
                },
                {
                  key: 'progress', header: 'Progress',
                  render: (d) => { const s = stageOf(d); return <PipelineStepper steps={STEPS} step={s.step} finished={s.finished} label={s.label} tone={s.tone} />; },
                },
                {
                  key: 'next', header: <span className="sr-only">Next step</span>, align: 'right',
                  render: (d) => {
                    const s = stageOf(d);
                    if (s.action === 'verify') {
                      return <Button as={Link} size="sm" variant="primary" to={`/verify?documentId=${encodeURIComponent(d.document_id)}`}>{s.outcome === 'patient' ? 'Link patient' : 'Verify'}</Button>;
                    }
                    if (s.action === 'retry') {
                      return <Button size="sm" icon={<RotateCcw size={14} />} loading={retry.isPending && retry.variables?.document_id === d.document_id} onClick={() => retry.mutate(d)}>Process again</Button>;
                    }
                    return <Button size="sm" variant="ghost" onClick={() => setOpenId(d.document_id)}>Details</Button>;
                  },
                },
              ]}
              empty={(
                <EmptyState icon={<FileText size={28} />} title={all.length ? 'No documents match' : 'No documents yet'}>
                  {all.length ? 'Choose another status or clear the search.' : 'Add documents above. They appear here as they are processed.'}
                </EmptyState>
              )}
            />
          </Card>
          {all.some(isProcessing) && <p role="status" className="text-caption text-fg-tertiary">Updating every few seconds while documents are being processed.</p>}
        </>
      )}

      {view === 'refused' && (
        <Card flush title="Refused uploads">
          {logs.isError && <Notice tone="critical" className="m-4">Upload logs could not be loaded.</Notice>}
          <DataTable
            caption="Uploads the server refused"
            rowKey={(l) => l.id}
            loading={logs.isLoading}
            rows={(logs.data || []).filter((l) => String(l.status).toUpperCase() === 'REJECTED')}
            initialSort={{ key: 'timestamp', dir: 'desc' }}
            columns={[
              { key: 'timestamp', header: 'When', sortable: true, render: (l) => <span className="whitespace-nowrap">{formatDateTime(l.timestamp)}</span> },
              { key: 'filename', header: 'File', sortable: true },
              { key: 'reason', header: 'Why it was refused', render: (l) => l.reason || 'No reason recorded' },
            ]}
            empty={<EmptyState title="No refused uploads" />}
          />
        </Card>
      )}

      <DocumentSheet
        doc={open}
        open={Boolean(open)}
        onOpenChange={(o) => { if (!o) setOpenId(null); }}
        canDelete={isAdmin}
        onRetry={(d) => retry.mutate(d)}
        retrying={retry.isPending}
        onDelete={(d) => remove.mutate(d)}
        deleting={remove.isPending}
      />
    </div>
  );
}
