import { useEffect, useState } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { CheckCircle2, FileSearch, XCircle } from 'lucide-react';
import { fetchUploadLogs } from '../../api';
import { Badge, Card, DataTable, EmptyState, Field, Input, Notice, Select } from '../../design-system';
import { formatDateTime } from '../../utils/time';
import { PAGE_SIZE, pageOf, uploadAccepted } from './complianceData';
import Pager from './Pager';

/** Every file sent for processing, accepted or refused, with the reason. */
export default function UploadLogPage() {
  const [query, setQuery] = useState({ result: '', filename: '', page: 0 });
  const [search, setSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(() => {
      const value = search.trim();
      setQuery((q) => (q.filename === value ? q : { ...q, filename: value, page: 0 }));
    }, 300);
    return () => clearTimeout(t);
  }, [search]);
  const { result, filename, page } = query;
  const logs = useQuery({
    queryKey: ['upload-log', query],
    queryFn: () => fetchUploadLogs({ skip: page * PAGE_SIZE, limit: PAGE_SIZE + 1, status: result, filename }),
    placeholderData: keepPreviousData,
  });
  const { rows, hasMore } = pageOf(logs.data);
  const narrowed = Boolean(result || filename);

  return (
    <div className="mx-auto flex w-full max-w-content flex-col gap-6 px-6 py-8 lg:px-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-title-lg font-semibold">Upload log</h1>
        <p className="text-body text-fg-secondary">Every file sent for processing, whether it was accepted or refused, and why.</p>
      </header>

      <form aria-label="Filter uploads" onSubmit={(e) => e.preventDefault()} className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-4">
        <Field label="Result" className="w-44">
          <Select value={result} onChange={(e) => setQuery((q) => ({ ...q, result: e.target.value, page: 0 }))}>
            <option value="">Any</option>
            <option value="ACCEPTED">Accepted</option>
            <option value="REJECTED">Refused</option>
          </Select>
        </Field>
        <Field label="File name" className="w-64"><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Contains…" /></Field>
      </form>

      {logs.isError && <Notice tone="critical" title="The upload log could not be loaded">Try again in a moment.</Notice>}
      <Card title="Uploads" flush>
        <DataTable
          caption="Upload attempts, newest first"
          rowKey={(r) => r.id}
          loading={logs.isLoading}
          rows={rows}
          columns={[
            { key: 'timestamp', header: 'When', render: (r) => <span className="whitespace-nowrap tabular-nums">{formatDateTime(r.timestamp)}</span> },
            { key: 'filename', header: 'File', render: (r) => <span className="block max-w-[22rem] truncate" title={r.filename}>{r.filename}</span> },
            {
              key: 'status',
              header: 'Result',
              render: (r) => (uploadAccepted(r)
                ? <Badge tone="success" icon={<CheckCircle2 size={12} />}>Accepted</Badge>
                : <Badge tone="critical" icon={<XCircle size={12} />}>Refused</Badge>),
            },
            { key: 'reason', header: 'Reason', render: (r) => r.reason || <span className="text-fg-tertiary">—</span> },
            { key: 'client_ip', header: 'From', render: (r) => (r.client_ip ? <span className="font-mono text-label">{r.client_ip}</span> : <span className="text-fg-tertiary">—</span>) },
          ]}
          empty={<EmptyState icon={<FileSearch size={20} />} title={narrowed ? 'No uploads match these filters' : 'No uploads recorded yet'} />}
        />
        <Pager page={page} hasMore={hasMore} onPage={(n) => setQuery((q) => ({ ...q, page: n }))} busy={logs.isFetching} />
      </Card>
    </div>
  );
}
