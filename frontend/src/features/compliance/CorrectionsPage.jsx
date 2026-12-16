import PropTypes from 'prop-types';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { ArrowRight, FileDown, FileSearch, X } from 'lucide-react';
import { exportCorrectionsForRetraining, fetchCorrectionSummary, fetchCorrections } from '../../api';
import {
  Badge, Button, Card, ConfidenceBand, DataTable, Dialog, EmptyState, Field, Input, MetricTile, Notice, Select, useToast,
} from '../../design-system';
import { confidenceBand, fieldMeta } from '../verify/fields';
import { formatDateTime } from '../../utils/time';
import { saveBlob } from '../../utils/download';
import { DECISIONS, PAGE_SIZE, actorLabel, dayRange, describeChange, pageOf } from './complianceData';
import Pager from './Pager';

const EMPTY = { action: '', field: '', exported: '', from: '', to: '' };
const detail = (err, fallback) => (typeof err?.response?.data?.detail === 'string' ? err.response.data.detail : fallback);

function Change({ row }) {
  const c = describeChange(row);
  if (c.before == null && c.after == null) return <span className="text-fg-secondary">{c.text}</span>;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {c.before != null && <span className={row.action === 'edit' || row.action === 'reject' ? 'text-fg-secondary line-through' : ''}>{c.before}</span>}
      {c.before != null && c.after != null && <ArrowRight size={12} aria-label="changed to" className="text-fg-tertiary" />}
      {c.after != null && <span className="font-medium">{c.after}</span>}
    </span>
  );
}
Change.propTypes = { row: PropTypes.object.isRequired };

function ExportDialog({ open, onOpenChange, count, onExport, busy, error }) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Export corrections for model retraining"
      description={`${count} correction${count === 1 ? '' : 's'} not exported yet.`}
      footer={(
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" icon={<FileDown size={16} />} loading={busy} onClick={onExport}>Export and download</Button>
        </>
      )}
    >
      <div className="flex flex-col gap-3 text-body">
        <ul className="list-disc pl-5 text-fg-secondary">
          <li>Values that could identify a patient are replaced by a one-way fingerprint. The reviewer is named by role only.</li>
          <li>Each correction is exported once. After this, these corrections are marked as exported and won’t be included again.</li>
          <li>The export is recorded in the audit log.</li>
        </ul>
        {error && <Notice tone="critical" title="Nothing was exported">{error}</Notice>}
      </div>
    </Dialog>
  );
}
ExportDialog.propTypes = {
  open: PropTypes.bool, onOpenChange: PropTypes.func.isRequired, count: PropTypes.number, onExport: PropTypes.func.isRequired, busy: PropTypes.bool, error: PropTypes.string,
};

/** Every confirm, edit and reject on an extracted value, by whom and when. */
export default function CorrectionsPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [query, setQuery] = useState({ filters: EMPTY, page: 0 });
  const { filters, page } = query;
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(null);
  const update = (next) => setQuery({ filters: next, page: 0 });
  const set = (key) => (e) => update({ ...filters, [key]: e.target.value });

  const range = dayRange(filters.from, filters.to);
  const params = {
    action: filters.action, field_name: filters.field.trim(), exported: filters.exported,
    ...range, skip: page * PAGE_SIZE, limit: PAGE_SIZE + 1,
  };
  const list = useQuery({ queryKey: ['corrections', 'list', params], queryFn: () => fetchCorrections(params), placeholderData: keepPreviousData });
  const summary = useQuery({ queryKey: ['corrections', 'summary', range], queryFn: () => fetchCorrectionSummary(range) });
  const { rows, hasMore } = pageOf(list.data);
  const valuesHidden = rows.length > 0 && rows.every((r) => !r.values_visible);
  const s = summary.data;
  const filtered = Object.values(filters).some(Boolean);

  const exportRows = useMutation({
    mutationFn: () => exportCorrectionsForRetraining(),
    onSuccess: (res) => {
      saveBlob(new Blob([JSON.stringify(res, null, 2)], { type: 'application/json' }), `corrections-${res.batch_id}.json`);
      setExporting(false);
      toast({ title: `${res.exported_count} correction${res.exported_count === 1 ? '' : 's'} exported`, description: `Batch ${res.batch_id}`, tone: 'success' });
      queryClient.invalidateQueries({ queryKey: ['corrections'] });
    },
    onError: (err) => setExportError(detail(err, 'Try again in a moment.')),
  });

  return (
    <div className="mx-auto flex w-full max-w-content flex-col gap-6 px-6 py-8 lg:px-8">
      <header className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-title-lg font-semibold">Correction log</h1>
          <p className="text-body text-fg-secondary">Every value a person confirmed, edited or rejected after it was read from a document.</p>
        </div>
        <Button
          className="ml-auto"
          icon={<FileDown size={16} />}
          disabled={!s?.not_exported}
          onClick={() => { setExportError(null); setExporting(true); }}
        >
          Export for retraining
        </Button>
      </header>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MetricTile label="Confirmed" value={s?.accepted ?? '—'} loading={summary.isLoading} />
        <MetricTile label="Edited" value={s?.edited ?? '—'} loading={summary.isLoading} />
        <MetricTile label="Rejected" value={s?.rejected ?? '—'} loading={summary.isLoading} />
        <MetricTile label="Not yet exported" value={s?.not_exported ?? '—'} loading={summary.isLoading} />
      </div>

      <form aria-label="Filter corrections" onSubmit={(e) => e.preventDefault()} className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-4">
        <Field label="Decision" className="w-44">
          <Select value={filters.action} onChange={set('action')}>
            <option value="">Any decision</option>
            {Object.entries(DECISIONS).map(([id, d]) => <option key={id} value={id}>{d.label}</option>)}
          </Select>
        </Field>
        <Field label="Field" className="w-52"><Input value={filters.field} onChange={set('field')} placeholder="e.g. medication" /></Field>
        <Field label="Export" className="w-44">
          <Select value={filters.exported} onChange={set('exported')}>
            <option value="">Any</option>
            <option value="false">Not exported</option>
            <option value="true">Exported</option>
          </Select>
        </Field>
        <Field label="From" className="w-40"><Input type="date" value={filters.from} onChange={set('from')} /></Field>
        <Field label="To" className="w-40"><Input type="date" value={filters.to} onChange={set('to')} /></Field>
        {filtered && <Button variant="ghost" icon={<X size={14} />} onClick={() => update(EMPTY)}>Clear filters</Button>}
      </form>

      {valuesHidden && (
        <Notice tone="info" title="Clinical values are hidden for your role">
          You can see what was decided, by whom and when. People with access to patient records can see the values.
        </Notice>
      )}
      {list.isError && <Notice tone="critical" title="Corrections could not be loaded">Try again in a moment.</Notice>}

      <Card title="Corrections" flush>
        <DataTable
          caption="Corrections, newest first"
          rowKey={(r) => r.id}
          loading={list.isLoading}
          rows={rows}
          columns={[
            { key: 'reviewed_at', header: 'When', render: (r) => <span className="whitespace-nowrap tabular-nums">{formatDateTime(r.reviewed_at)}</span> },
            { key: 'field_name', header: 'Field', render: (r) => fieldMeta(r.field_name).label },
            { key: 'action', header: 'Decision', render: (r) => <Badge tone={DECISIONS[r.action]?.tone}>{DECISIONS[r.action]?.label || r.action}</Badge> },
            { key: 'change', header: 'Value', render: (r) => <Change row={r} /> },
            {
              key: 'confidence',
              header: 'Read with',
              render: (r) => (typeof r.confidence_score === 'number' ? <ConfidenceBand band={confidenceBand(r.confidence_score)} /> : <span className="text-fg-tertiary">—</span>),
            },
            { key: 'reviewer', header: 'By', render: (r) => <span className="text-fg-secondary">{actorLabel(r.reviewer_email, r.reviewer_role)}</span> },
            { key: 'exported', header: 'Export', render: (r) => (r.retraining_exported ? <Badge tone="neutral">Exported</Badge> : <span className="text-fg-tertiary">Not yet</span>) },
          ]}
          empty={<EmptyState icon={<FileSearch size={20} />} title={filtered ? 'No corrections match these filters' : 'No corrections recorded yet'} />}
        />
        <Pager page={page} hasMore={hasMore} onPage={(n) => setQuery((q) => ({ ...q, page: n }))} busy={list.isFetching} />
      </Card>

      <ExportDialog
        open={exporting}
        onOpenChange={setExporting}
        count={s?.not_exported || 0}
        onExport={() => exportRows.mutate()}
        busy={exportRows.isPending}
        error={exportError}
      />
    </div>
  );
}
