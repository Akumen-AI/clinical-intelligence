import PropTypes from 'prop-types';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GitMerge, ScanSearch, UserX } from 'lucide-react';
import { fetchDuplicate, fetchDuplicates, ignoreDuplicate, mergeDuplicate, scanDuplicates } from '../../api';
import {
  Badge, Button, Card, Checkbox, Dialog, EmptyState, Field, Notice, Skeleton, Tabs, Textarea, cx, useToast,
} from '../../design-system';
import { formatDate, formatDateTime } from '../../utils/time';
import {
  COMPARE_FIELDS, COMPARISON, matchReasons, matchStrength, mergeMoves, mrnText, patientLabel, recordCount,
} from './qualityData';

const detail = (err, fallback) => (typeof err?.response?.data?.detail === 'string' ? err.response.data.detail : fallback);
const OUTCOME = { merged: { label: 'Merged', tone: 'info' }, ignored: { label: 'Not a duplicate', tone: 'neutral' } };

function PairList({ pairs, loading, selected, onSelect, resolved }) {
  if (loading) return <div className="flex flex-col gap-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-20 w-full" />)}</div>;
  if (!pairs.length) {
    return (
      <EmptyState
        title={resolved ? 'Nothing resolved yet' : 'No pairs to review'}
        icon={<ScanSearch size={20} />}
      >
        {resolved ? 'Merged pairs and pairs marked as different people appear here.' : 'Run a scan to look for records that may belong to the same person.'}
      </EmptyState>
    );
  }
  return (
    <ul aria-label={resolved ? 'Resolved pairs' : 'Pairs to review'} className="flex flex-col gap-2">
      {pairs.map((p) => {
        const active = p.id === selected;
        return (
          <li key={p.id}>
            <button
              type="button"
              aria-current={active ? 'true' : undefined}
              onClick={() => onSelect(p.id)}
              className={cx(
                'flex w-full flex-col gap-1.5 rounded-lg border bg-surface p-3 text-left hover:border-border-strong',
                active ? 'border-accent ring-1 ring-accent' : 'border-border',
              )}
            >
              <span className="flex items-center gap-2 text-body font-medium">
                <span className="truncate">{patientLabel(p.patient_a)}</span>
                <span className="shrink-0 font-normal text-fg-tertiary">and</span>
                <span className="truncate">{patientLabel(p.patient_b)}</span>
              </span>
              <span className="flex flex-wrap items-center gap-1.5 text-label text-fg-secondary">
                {resolved
                  ? <Badge tone={OUTCOME[p.status]?.tone}>{OUTCOME[p.status]?.label || p.status}</Badge>
                  : <Badge>{matchStrength(p.similarity_score)}</Badge>}
                <span>{matchReasons(p.match_reasons).join(' · ')}</span>
              </span>
              <span className="text-caption text-fg-tertiary">
                {resolved && p.resolved_at ? `Resolved ${formatDateTime(p.resolved_at)}` : `Flagged ${formatDateTime(p.flagged_at)}`}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
PairList.propTypes = {
  pairs: PropTypes.array.isRequired, loading: PropTypes.bool, selected: PropTypes.string, onSelect: PropTypes.func.isRequired, resolved: PropTypes.bool,
};

const fieldValue = (p, key) => {
  const v = p?.[key];
  if (!v) return <span className="text-fg-tertiary">Not recorded</span>;
  if (key === 'mrn') return <span className="font-mono">{v}</span>;
  return key === 'dob' ? formatDate(v) || v : v;
};

/** Both records side by side: identity first, then what each record holds. */
function PairCompare({ pair }) {
  const a = pair.patient_a || {};
  const b = pair.patient_b || {};
  const rows = [
    ...COMPARE_FIELDS.map(([key, label]) => ({ key, label, a: fieldValue(a, key), b: fieldValue(b, key), cmp: pair.comparison?.[key] })),
    { key: 'patient_number', label: 'Record number', a: a.patient_number ? <span className="font-mono">{a.patient_number}</span> : <span className="text-fg-tertiary">None</span>, b: b.patient_number ? <span className="font-mono">{b.patient_number}</span> : <span className="text-fg-tertiary">None</span> },
    { key: 'created_at', label: 'Created', a: formatDate(a.created_at) || '—', b: formatDate(b.created_at) || '—' },
    { key: 'records', label: 'Holds', a: mergeMoves(a.records).join(', ') || 'Nothing yet', b: mergeMoves(b.records).join(', ') || 'Nothing yet' },
  ];
  return (
    <table className="w-full table-fixed border-collapse text-body">
      <caption className="sr-only">The two records compared</caption>
      <thead>
        <tr className="border-b border-border text-left text-label text-fg-secondary">
          <th scope="col" className="w-36 py-2 pr-3 font-medium">Field</th>
          <th scope="col" className="py-2 pr-3 font-medium">Record A</th>
          <th scope="col" className="py-2 pr-3 font-medium">Record B</th>
          <th scope="col" className="w-32 py-2 font-medium">Compared</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} className="border-b border-border align-top">
            <th scope="row" className="py-2 pr-3 text-left text-label font-medium text-fg-secondary">{r.label}</th>
            <td className="break-words py-2 pr-3">{r.a}</td>
            <td className="break-words py-2 pr-3">{r.b}</td>
            <td className="py-2">{r.cmp ? <Badge tone={COMPARISON[r.cmp]?.tone}>{COMPARISON[r.cmp]?.label || r.cmp}</Badge> : null}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
PairCompare.propTypes = { pair: PropTypes.object.isRequired };

function MergeDialog({ pair, open, onOpenChange, onMerge, busy, error }) {
  const [keep, setKeep] = useState('a');
  const [sure, setSure] = useState(false);
  const kept = keep === 'a' ? pair.patient_a : pair.patient_b;
  const gone = keep === 'a' ? pair.patient_b : pair.patient_a;
  const moves = mergeMoves(gone?.records);
  const close = (v) => { if (!v) { setSure(false); setKeep('a'); } onOpenChange(v); };
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      size="lg"
      title="Merge these records"
      description="Choose the record to keep. The other record's documents and clinical entries move into it."
      footer={(
        <>
          <Button variant="ghost" onClick={() => close(false)}>Cancel</Button>
          <Button variant="primary" icon={<GitMerge size={16} />} disabled={!sure} loading={busy} onClick={() => onMerge(kept.patient_id)}>
            Merge into {patientLabel(kept)}
          </Button>
        </>
      )}
    >
      <div className="flex flex-col gap-4">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-label font-medium">Keep</legend>
          {[['a', pair.patient_a], ['b', pair.patient_b]].map(([id, p]) => (
            <label key={id} className={cx('flex cursor-pointer items-start gap-3 rounded-md border p-3', keep === id ? 'border-accent bg-accent-subtle' : 'border-border')}>
              <input type="radio" name="keep" value={id} checked={keep === id} onChange={() => setKeep(id)} className="mt-1 accent-accent" />
              <span className="flex flex-col">
                <span className="font-medium">Record {id.toUpperCase()}: {patientLabel(p)}</span>
                <span className="text-label text-fg-secondary">
                  {p?.mrn ? <><span className="font-mono">{mrnText(p.mrn)}</span> · </> : null}
                  {p?.dob ? `Born ${formatDate(p.dob) || p.dob} · ` : ''}{recordCount(p?.records)} items on record
                </span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="flex flex-col gap-1 rounded-md border border-border bg-canvas p-3 text-body">
          <p className="font-medium">What happens</p>
          <ul className="list-disc pl-5 text-fg-secondary">
            <li>{moves.length ? `Moves ${moves.join(', ')} from ${patientLabel(gone)} into ${patientLabel(kept)}.` : `${patientLabel(gone)} holds no documents or entries to move.`}</li>
            <li>{patientLabel(gone)} is marked as merged and no longer appears in patient search.</li>
            <li>Diagnoses are never moved automatically. Any on {patientLabel(gone)} stay there for a clinician to review.</li>
            <li>The merge is recorded in the audit log. It can’t be undone from this screen.</li>
          </ul>
        </div>
        {error && <Notice tone="critical" title="The records were not merged">{error}</Notice>}
        <Checkbox checked={sure} onChange={(e) => setSure(e.target.checked)} label="I have compared both records and they are the same person." />
      </div>
    </Dialog>
  );
}
MergeDialog.propTypes = {
  pair: PropTypes.object.isRequired, open: PropTypes.bool, onOpenChange: PropTypes.func.isRequired, onMerge: PropTypes.func.isRequired, busy: PropTypes.bool, error: PropTypes.string,
};

function NotDuplicateDialog({ open, onOpenChange, onSave, busy, error }) {
  const [reason, setReason] = useState('');
  const close = (v) => { if (!v) setReason(''); onOpenChange(v); };
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title="Keep both records"
      description="Mark this pair as two different people. They won't be flagged as a pair again."
      footer={(
        <>
          <Button variant="ghost" onClick={() => close(false)}>Cancel</Button>
          <Button variant="primary" disabled={!reason.trim()} loading={busy} onClick={() => onSave(reason.trim())}>Keep both</Button>
        </>
      )}
    >
      <div className="flex flex-col gap-3">
        <Field label="Why are these different people?" hint="Recorded in the audit log.">
          <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Twins: different first names on photo ID" />
        </Field>
        {error && <Notice tone="critical" title="Not saved">{error}</Notice>}
      </div>
    </Dialog>
  );
}
NotDuplicateDialog.propTypes = {
  open: PropTypes.bool, onOpenChange: PropTypes.func.isRequired, onSave: PropTypes.func.isRequired, busy: PropTypes.bool, error: PropTypes.string,
};

function PairPanel({ flagId, onResolved }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const pair = useQuery({ queryKey: ['duplicates', 'pair', flagId], queryFn: () => fetchDuplicate(flagId) });
  const [dialog, setDialog] = useState(null);
  const [error, setError] = useState(null);
  const done = (title) => {
    setDialog(null);
    toast({ title, tone: 'success' });
    queryClient.invalidateQueries({ queryKey: ['duplicates'] });
    onResolved();
  };
  const merge = useMutation({
    mutationFn: (keepId) => mergeDuplicate(flagId, keepId),
    onSuccess: () => done('Records merged'),
    onError: (err) => setError(detail(err, 'Try again, or reload to see whether someone else resolved this pair.')),
  });
  const ignore = useMutation({
    mutationFn: (reason) => ignoreDuplicate(flagId, reason),
    onSuccess: () => done('Kept as two records'),
    onError: (err) => setError(detail(err, 'Try again, or reload to see whether someone else resolved this pair.')),
  });
  const open = (which) => { setError(null); setDialog(which); };

  if (pair.isLoading) return <Card title="Compare"><Skeleton className="h-64 w-full" /></Card>;
  if (pair.isError) {
    return (
      <Notice tone="critical" title="This pair could not be loaded">
        {pair.error?.response?.status === 403 ? 'You can only compare records of patients you have access to.' : 'Try again in a moment.'}
      </Notice>
    );
  }
  const p = pair.data;
  const pending = p.status === 'pending';
  return (
    <Card
      title="Compare"
      actions={pending ? (
        <div className="flex gap-2">
          <Button icon={<UserX size={16} />} onClick={() => open('ignore')}>Not the same person</Button>
          <Button variant="primary" icon={<GitMerge size={16} />} onClick={() => open('merge')}>Merge…</Button>
        </div>
      ) : null}
    >
      <div className="flex flex-col gap-4">
        <p className="flex flex-wrap items-center gap-2 text-body text-fg-secondary">
          <Badge>{matchStrength(p.similarity_score)}</Badge>
          Flagged because of: {matchReasons(p.match_reasons).join(', ').toLowerCase() || 'record details'}.
        </p>
        {!pending && (
          <Notice tone="info" title={p.status === 'merged' ? 'Merged' : 'Kept as two records'}>
            {p.status === 'merged'
              ? `Merged into ${patientLabel(p.merged_into_id === p.patient_a?.patient_id ? p.patient_a : p.patient_b)}`
              : 'Marked as two different people'}
            {p.resolved_at ? ` on ${formatDateTime(p.resolved_at)}.` : '.'} The reason and who decided are in the audit log.
          </Notice>
        )}
        <PairCompare pair={p} />
      </div>
      {pending && (
        <>
          <MergeDialog pair={p} open={dialog === 'merge'} onOpenChange={(v) => setDialog(v ? 'merge' : null)} onMerge={(id) => merge.mutate(id)} busy={merge.isPending} error={error} />
          <NotDuplicateDialog open={dialog === 'ignore'} onOpenChange={(v) => setDialog(v ? 'ignore' : null)} onSave={(r) => ignore.mutate(r)} busy={ignore.isPending} error={error} />
        </>
      )}
    </Card>
  );
}
PairPanel.propTypes = { flagId: PropTypes.string.isRequired, onResolved: PropTypes.func.isRequired };

/** Pairs of records that may be the same person: compare, then merge or keep both. */
export default function DuplicatesPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'resolved' ? 'resolved' : 'pending';
  const selected = params.get('pair');
  const list = useQuery({
    queryKey: ['duplicates', 'list', view],
    queryFn: () => fetchDuplicates(view === 'pending' ? 'pending' : ''),
  });
  const pairs = (list.data || []).filter((p) => (view === 'pending' ? p.status === 'pending' : p.status !== 'pending'));
  const current = selected && pairs.some((p) => p.id === selected) ? selected : pairs[0]?.id || null;

  const select = (id) => setParams((prev) => { const next = new URLSearchParams(prev); next.set('pair', id); return next; }, { replace: true });
  const setView = (v) => setParams(v === 'resolved' ? { view: 'resolved' } : {}, { replace: true });
  const scan = useMutation({
    mutationFn: () => scanDuplicates(),
    onSuccess: (res) => {
      const n = res?.created_flags_count || 0;
      toast({ title: n ? `${n} new pair${n === 1 ? '' : 's'} to review` : 'No new pairs found', tone: n ? 'info' : 'success' });
      queryClient.invalidateQueries({ queryKey: ['duplicates'] });
    },
    onError: (err) => toast({ title: 'The scan did not run', description: detail(err, 'Try again in a moment.'), tone: 'critical' }),
  });

  // Radix renders only the active tab's content, so both tabs can share one body.
  const body = (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(280px,360px)_1fr]">
      <PairList pairs={pairs} loading={list.isLoading} selected={current} onSelect={select} resolved={view === 'resolved'} />
      {current && (
        <PairPanel key={current} flagId={current} onResolved={() => setParams(view === 'resolved' ? { view: 'resolved' } : {}, { replace: true })} />
      )}
    </div>
  );

  return (
    <div className="mx-auto flex w-full max-w-content flex-col gap-6 px-6 py-8 lg:px-8">
      <header className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-title-lg font-semibold">Duplicate records</h1>
          <p className="text-body text-fg-secondary">Records that may belong to the same person. Compare them, then merge or keep both.</p>
        </div>
        <Button className="ml-auto" icon={<ScanSearch size={16} />} loading={scan.isPending} onClick={() => scan.mutate()}>Scan for duplicates</Button>
      </header>

      {list.isError && <Notice tone="critical" title="Pairs could not be loaded">Try again in a moment.</Notice>}
      <Tabs
        label="Pairs"
        value={view}
        onValueChange={setView}
        tabs={[
          { value: 'pending', label: view === 'pending' && list.data ? `To review (${pairs.length})` : 'To review', content: body },
          { value: 'resolved', label: 'Resolved', content: body },
        ]}
      />
    </div>
  );
}
