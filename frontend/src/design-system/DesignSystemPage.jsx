import PropTypes from 'prop-types';
import { useState } from 'react';
import { Check, FileText, MoreHorizontal, Plus, Trash2 } from 'lucide-react';
import { useTheme } from '../app/theme/useTheme';
import {
  Badge, Button, Card, Checkbox, ConfidenceBand, DataTable, Dialog, EmptyState, Field, IconButton, Input, Kbd,
  Menu, MetricTile, Notice, Select, Sheet, Skeleton, Spinner, Tabs, Textarea, Tooltip, useToast,
} from './index';

const COLORS = [
  ['canvas', 'Canvas'], ['surface', 'Surface'], ['surface-sunken', 'Surface sunken'], ['border', 'Border'],
  ['border-strong', 'Border strong'], ['fg', 'Text'], ['fg-secondary', 'Text secondary'], ['fg-tertiary', 'Text tertiary'],
  ['accent', 'Accent (actions, focus)'], ['accent-subtle', 'Accent subtle'], ['critical', 'Critical'], ['critical-subtle', 'Critical subtle'],
  ['caution', 'Caution'], ['caution-subtle', 'Caution subtle'], ['success', 'Success'], ['success-subtle', 'Success subtle'],
  ['info', 'Info'], ['info-subtle', 'Info subtle'], ['paper', 'Paper (documents)'], ['ink', 'Ink (documents)'],
  ['mark-check', 'Mark: to check'], ['mark-focus', 'Mark: selected'], ['mark-ok', 'Mark: confirmed'], ['mark-reject', 'Mark: rejected'],
];

const TYPE = [
  ['text-display', 'display 28/36', 'Good morning'],
  ['text-title-lg', 'title-lg 22/28', 'Daniel Reyes'],
  ['text-title', 'title 18/24', 'Active medications'],
  ['text-body-lg', 'body-lg 16/24', 'The dose was raised to twice daily after HbA1c rose.'],
  ['text-body', 'body 14/20', 'Metformin 500 mg · oral · twice daily'],
  ['text-label', 'label 13/18', 'Frequency'],
  ['text-caption', 'caption 12/16', 'Verified by Rosa Mendes · 9 Dec 2026, 10:04'],
];

const Section = ({ title, children }) => (
  <section className="flex flex-col gap-4 border-t border-border pt-6">
    <h2 className="text-title font-semibold">{title}</h2>
    {children}
  </section>
);
Section.propTypes = { title: PropTypes.string.isRequired, children: PropTypes.node };

const SAMPLE_ROWS = [
  { id: 1, name: 'Daniel Reyes', mrn: 'MRN-2006', status: 'Needs verification' },
  { id: 2, name: 'Amara Osei', mrn: 'MRN-2011', status: 'Added to record' },
  { id: 3, name: 'Wei Zhang', mrn: 'MRN-2019', status: 'Failed' },
];
const STATUS_TONE = { 'Needs verification': 'caution', 'Added to record': 'success', Failed: 'critical' };

/** Development-only reference: every token and component, in the current theme. */
export default function DesignSystemPage() {
  const { resolved, setPreference } = useTheme();
  const { toast } = useToast();
  const [dialog, setDialog] = useState(false);
  const [sheet, setSheet] = useState(false);

  return (
    <div className="mx-auto flex max-w-content flex-col gap-8 px-8 py-8">
      <header className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-display font-semibold">Design system</h1>
          <p className="text-body-lg text-fg-secondary">Tokens and components. Development builds only.</p>
        </div>
        <Button className="ml-auto" onClick={() => setPreference(resolved === 'dark' ? 'light' : 'dark')}>
          Show {resolved === 'dark' ? 'light' : 'dark'} theme
        </Button>
      </header>

      <Section title="Colour">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3">
          {COLORS.map(([token, label]) => (
            <div key={token} className="flex flex-col gap-1">
              <div className="h-12 rounded-md border border-border" style={{ background: `rgb(var(--${token}))` }} />
              <span className="text-label font-medium">{label}</span>
              <span className="font-mono text-caption text-fg-tertiary">--{token}</span>
            </div>
          ))}
        </div>
        <p className="text-label text-fg-secondary">Every text pair passes WCAG AA in both themes: <code className="font-mono">npm run check:contrast</code>.</p>
      </Section>

      <Section title="Type · IBM Plex Sans and Mono">
        <div className="flex flex-col">
          {TYPE.map(([cls, name, sample]) => (
            <div key={cls} className="flex items-baseline gap-6 border-b border-border py-2">
              <span className="w-32 shrink-0 font-mono text-caption text-fg-tertiary">{name}</span>
              <span className={cls}>{sample}</span>
            </div>
          ))}
          <div className="flex items-baseline gap-6 py-2">
            <span className="w-32 shrink-0 font-mono text-caption text-fg-tertiary">mono 13/18</span>
            <span className="font-mono text-label">MRN-2006 · E11.9 · 4548-4 · Il1 O0</span>
          </div>
        </div>
      </Section>

      <Section title="Buttons">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" icon={<Check size={16} />}>Confirm</Button>
          <Button>Edit</Button>
          <Button variant="ghost">Cancel</Button>
          <Button variant="danger" icon={<Trash2 size={16} />}>Delete document</Button>
          <Button variant="primary" loading>Saving…</Button>
          <Button disabled>Disabled</Button>
          <Button size="sm" icon={<Plus size={14} />}>Small</Button>
          <IconButton label="More actions" icon={<MoreHorizontal size={16} />} />
          <IconButton label="Open document" variant="outline" icon={<FileText size={16} />} />
          <span className="flex items-center gap-1 text-label text-fg-secondary">Confirm <Kbd>Enter</Kbd> Reject <Kbd>R</Kbd></span>
        </div>
      </Section>

      <Section title="Forms">
        <div className="grid max-w-2xl grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Drug"><Input defaultValue="Metformin" /></Field>
          <Field label="Dose" hint="Number and unit, e.g. 500 mg"><Input defaultValue="500 mg" /></Field>
          <Field label="Route"><Select defaultValue="oral"><option value="oral">Oral</option><option value="iv">Intravenous</option></Select></Field>
          <Field label="Frequency" error="Choose how often it is taken"><Input defaultValue="" /></Field>
          <Field label="Note" optional className="sm:col-span-2"><Textarea rows={3} /></Field>
          <Checkbox className="sm:col-span-2" label="I have checked each value against the source document" description="Required before confirming several fields together." />
        </div>
      </Section>

      <Section title="Status">
        <div className="flex flex-wrap items-center gap-2">
          <ConfidenceBand band="high" score={0.86} />
          <ConfidenceBand band="check" score={0.62} />
          <ConfidenceBand band="low" score={0.31} />
          <Badge outline="dashed">Extracted, unverified</Badge>
          <Badge tone="success">Verified</Badge>
          <Badge tone="info">Info</Badge>
          <Badge tone="accent">12</Badge>
          <Spinner label="Processing" />
        </div>
        <div className="flex max-w-2xl flex-col gap-2">
          <Notice tone="critical" title="Allergies">Penicillin: anaphylaxis (severe)</Notice>
          <Notice tone="caution" title="Allergies not recorded">Ask the patient and add them to the record.</Notice>
          <Notice tone="success">Document added to the record.</Notice>
          <Notice tone="info">Answers come only from this patient’s verified documents.</Notice>
        </div>
      </Section>

      <Section title="Metric tiles">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
          <MetricTile label="To verify" value={12} unit="documents" note="Open the queue" tone="accent" emphasis to="/_ds" />
          <MetricTile label="Need a patient" value={3} note="Confirm identity first" tone="critical" />
          <MetricTile label="Oldest wait" value="2 h 10 m" note="Longer than the 2 hour target" tone="caution" />
          <MetricTile label="Loading" loading />
        </div>
      </Section>

      <Section title="Table">
        <Card flush>
          <DataTable
            caption="Sample records"
            rowKey={(r) => r.id}
            rows={SAMPLE_ROWS}
            initialSort={{ key: 'name', dir: 'asc' }}
            columns={[
              { key: 'name', header: 'Name', sortable: true },
              { key: 'mrn', header: 'MRN', sortable: true, render: (r) => <span className="font-mono text-label">{r.mrn}</span> },
              { key: 'status', header: 'Status', sortable: true, render: (r) => <Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge> },
            ]}
          />
        </Card>
      </Section>

      <Section title="Overlays and feedback">
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => setDialog(true)}>Open dialog</Button>
          <Button onClick={() => setSheet(true)}>Open source sheet</Button>
          <Menu
            label="Document actions"
            trigger={<Button trailing={<MoreHorizontal size={16} />}>Menu</Button>}
            items={[
              { label: 'Open document', icon: <FileText size={14} /> },
              { label: 'Delete document', icon: <Trash2 size={14} />, tone: 'critical', separatorBefore: true },
            ]}
          />
          <Tooltip content="Supplementary text only"><Button>Tooltip</Button></Tooltip>
          <Button
            variant="primary"
            onClick={() => toast({ title: 'Metformin confirmed', action: { label: 'Undo', onAction: () => toast({ title: 'Confirmation undone' }) } })}
          >
            Toast with undo
          </Button>
          <Button onClick={() => toast({ title: 'Could not save', description: 'Check your connection and try again.', tone: 'critical' })}>Error toast</Button>
        </div>
        <Tabs
          label="Patient record"
          tabs={[
            { value: 'summary', label: 'Summary', content: <p className="text-fg-secondary">Summary content</p> },
            { value: 'timeline', label: 'Timeline', content: <p className="text-fg-secondary">Timeline content</p> },
            { value: 'ask', label: 'Ask', content: <p className="text-fg-secondary">Ask content</p> },
          ]}
        />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Card><EmptyState icon={<Check size={28} />} title="Nothing needs attention">Every document has a patient.</EmptyState></Card>
          <Card title="Loading"><div className="flex flex-col gap-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-4 w-1/2" /><Skeleton className="h-4 w-3/4" /></div></Card>
        </div>
        <Dialog
          open={dialog}
          onOpenChange={setDialog}
          title="Confirm 3 fields together?"
          description="You are confirming Lisinopril 10 mg, Blood pressure 142/88 and Discharge date 9 Dec 2026."
          footer={<><Button onClick={() => setDialog(false)}>Cancel</Button><Button variant="primary" onClick={() => setDialog(false)}>Confirm 3 fields</Button></>}
        >
          <Checkbox label="I have checked each value against the source document" />
        </Dialog>
        <Sheet open={sheet} onOpenChange={setSheet} title="Source" description="Discharge summary · 9 Dec 2026 · page 1">
          <div className="rounded-sm border border-border-strong bg-paper p-4 font-mono text-label text-ink">
            1. <mark className="bg-accent/15 text-ink outline outline-2 outline-accent">Metformin 500mg PO BD</mark>
          </div>
        </Sheet>
      </Section>
    </div>
  );
}
