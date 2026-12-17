import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, RefreshCw, Upload } from 'lucide-react';
import { fetchPolicyDocuments, reindexPolicies, uploadPolicyDocuments } from '../../api';
import { useAuth } from '../../contexts/useAuth';
import { hasAccess } from '../../utils/rbac';
import { Badge, Button, Card, EmptyState, Notice, Skeleton, useToast } from '../../design-system';
import { formatDateTime } from '../../utils/time';
import PolicyChat from './PolicyChat';
import PolicySourceSheet from './PolicySourceSheet';
import { policyFileProblem } from './policyData';

const describe = (err, fallback) => (typeof err?.response?.data?.detail === 'string' ? err.response.data.detail : fallback);

/**
 * Hospital policy: ask the assistant, browse the library. Those who maintain policies add
 * documents and rebuild the search index here; only readers can open policy text.
 */
export default function PoliciesPage() {
  const { user } = useAuth();
  const canAsk = hasAccess(user?.role, 'policyChat');
  const canMaintain = hasAccess(user?.role, 'policyUpload');
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const library = useQuery({ queryKey: ['policy', 'documents'], queryFn: fetchPolicyDocuments });
  const [source, setSource] = useState(null);
  const [uploadError, setUploadError] = useState(null);
  const fileRef = useRef(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['policy', 'documents'] });

  const upload = useMutation({
    mutationFn: (files) => uploadPolicyDocuments(files),
    onSuccess: (r) => {
      setUploadError(null);
      toast({ title: `${r.uploaded_documents.length} polic${r.uploaded_documents.length === 1 ? 'y' : 'ies'} added`, description: `The library now has ${r.chunks_ingested} searchable sections.`, tone: 'success' });
      refresh();
    },
    onError: (err) => setUploadError(describe(err, 'The policies could not be added.')),
  });
  const reindex = useMutation({
    mutationFn: () => reindexPolicies(),
    onSuccess: (r) => { toast({ title: 'Search index rebuilt', description: `${r.chunks_ingested} searchable sections.`, tone: 'success' }); refresh(); },
    onError: (err) => toast({ title: 'The index could not be rebuilt', description: describe(err, undefined), tone: 'critical' }),
  });

  const pick = (files) => {
    const list = [...(files || [])];
    const problem = list.map((f) => policyFileProblem(f) && `${f.name}: ${policyFileProblem(f)}`).find(Boolean);
    if (problem) return setUploadError(problem);
    if (list.length) upload.mutate(list);
    return undefined;
  };

  const docs = library.data || [];
  const unindexed = docs.filter((d) => !d.sections_indexed).length;
  const outdated = docs.filter((d) => d.index_outdated).length;

  return (
    <div className="mx-auto flex w-full max-w-content flex-col gap-6 px-6 py-8 lg:px-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-title-lg font-semibold">Policies</h1>
        <p className="text-body text-fg-secondary">
          {canAsk ? 'Ask about hospital policies and procedures, or read them in full.' : 'Keep the policy library up to date. Staff search it from the Policies page.'}
        </p>
      </header>

      <div className={canAsk ? 'grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]' : 'flex flex-col gap-6'}>
        {canAsk && (
          <section aria-label="Ask about policy" className="flex min-h-[420px] flex-col rounded-lg border border-border bg-surface p-4">
            <PolicyChat onOpenSource={setSource} />
          </section>
        )}

        <div className="flex flex-col gap-4">
          {canMaintain && (
            <Card title="Maintain the library">
              <div className="flex flex-col gap-3">
                <p className="text-label text-fg-secondary">Add or replace policies as Markdown (.md) or plain text (.txt). A file with the same name replaces the old one. Adding rebuilds the search index.</p>
                {uploadError && <Notice tone="critical">{uploadError}</Notice>}
                {unindexed > 0 && <Notice tone="caution">{unindexed} polic{unindexed === 1 ? 'y is' : 'ies are'} not searchable yet. Rebuild the index.</Notice>}
                {outdated > 0 && (
                  <Notice tone="caution" title="Rebuild the index">
                    {outdated} polic{outdated === 1 ? 'y was' : 'ies were'} indexed by an older version as whole documents. Rebuild so answers point to the exact section.
                  </Notice>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" icon={<Upload size={16} />} loading={upload.isPending} onClick={() => fileRef.current?.click()}>Add policies</Button>
                  <Button icon={<RefreshCw size={16} />} loading={reindex.isPending} onClick={() => reindex.mutate()}>Rebuild index</Button>
                </div>
                <input ref={fileRef} type="file" multiple accept=".md,.txt,text/markdown,text/plain" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
              </div>
            </Card>
          )}

          <Card title={`Library${docs.length ? ` (${docs.length})` : ''}`} flush>
            {library.isLoading && <div className="p-4"><Skeleton className="h-24 w-full" /></div>}
            {library.isError && <Notice tone="critical" className="m-4">The library could not be loaded.</Notice>}
            {library.isSuccess && !docs.length && <EmptyState icon={<BookOpen size={24} />} title="No policies yet" />}
            <ul className="flex flex-col divide-y divide-border">
              {docs.map((d) => (
                <li key={d.filename} className="flex items-start gap-3 px-4 py-3">
                  <BookOpen size={16} className="mt-0.5 shrink-0 text-fg-tertiary" aria-hidden="true" />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    {canAsk ? (
                      <button type="button" onClick={() => setSource({ filename: d.filename, title: d.title })} className="text-left font-medium text-accent hover:underline">{d.title}</button>
                    ) : (
                      <span className="font-medium">{d.title}</span>
                    )}
                    <span className="text-caption text-fg-tertiary">Updated {formatDateTime(d.modified_at)}</span>
                  </div>
                  {d.sections_indexed
                    ? <Badge>{d.sections_indexed} section{d.sections_indexed === 1 ? '' : 's'}</Badge>
                    : <Badge tone="caution">Not searchable</Badge>}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>

      <PolicySourceSheet open={Boolean(source)} onOpenChange={(o) => { if (!o) setSource(null); }} {...(source || {})} />
    </div>
  );
}
