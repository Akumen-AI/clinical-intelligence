import PropTypes from 'prop-types';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { NotebookPen } from 'lucide-react';
import { saveNote } from '../../api';
import { queryKeys, useContextPanel, useNotes } from '../../api/queries';
import { Button, Card, EmptyState, Field, Notice, Skeleton, Textarea, useToast } from '../../design-system';
import { ROLE_LABELS } from '../../utils/rbac';
import { formatDateTime } from '../../utils/time';
import { safeContextPanel } from './patientData';

const ContextSection = ({ title, items, empty, render }) => (
  <section className="flex flex-col gap-1.5">
    <h3 className="text-caption font-semibold uppercase tracking-wide text-fg-tertiary">{title}</h3>
    {items.length ? <ul className="flex flex-col gap-1 text-label">{items.map(render)}</ul> : <p className="text-label text-fg-tertiary">{empty}</p>}
  </section>
);
ContextSection.propTypes = { title: PropTypes.string, items: PropTypes.array, empty: PropTypes.string, render: PropTypes.func };

/**
 * Clinical notes, newest first, with what you need while writing beside the box:
 * medications, allergies, prior results and history. Never diagnoses (AC-3); a note that
 * states one is refused by the server and the reason is shown.
 */
export default function NotesTab({ patientId, canWrite }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const notes = useNotes(patientId);
  const context = useContextPanel(patientId, { enabled: canWrite });
  const panel = safeContextPanel(context.data);
  const [content, setContent] = useState('');
  const [error, setError] = useState(null);

  const save = useMutation({
    mutationFn: () => saveNote({ patient_id: patientId, content: content.trim() }),
    onSuccess: () => {
      setContent('');
      setError(null);
      queryClient.invalidateQueries({ queryKey: queryKeys.notes(patientId) });
      toast({ title: 'Note saved', tone: 'success' });
    },
    onError: (err) => {
      const detail = err.response?.data?.detail;
      if (err.response?.status === 422 && typeof detail === 'string' && detail.includes('AC-3')) {
        const phrase = detail.split(':').slice(1).join(':').trim();
        setError({ title: 'Notes cannot state a diagnosis', text: `${phrase ? `“${phrase}” reads as a diagnostic conclusion. ` : ''}Describe what you observed and did instead.` });
      } else {
        setError({ title: 'The note was not saved', text: typeof detail === 'string' ? detail : 'Try again in a moment.' });
      }
    },
  });

  const list = [...(notes.data || [])].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-6">
        {canWrite ? (
          <form onSubmit={(e) => { e.preventDefault(); if (content.trim()) save.mutate(); }} className="flex flex-col gap-3">
            {error && <Notice tone="critical" title={error.title}>{error.text}</Notice>}
            <Field label="New note" hint="Write what you observed and what you did. Notes are kept with the record and cannot be edited later.">
              <Textarea rows={5} value={content} onChange={(e) => setContent(e.target.value)} />
            </Field>
            <Button type="submit" variant="primary" className="self-end" loading={save.isPending} disabled={!content.trim()}>Save note</Button>
          </form>
        ) : (
          <Notice tone="info">You can read notes. Doctors and nurses write them.</Notice>
        )}

        <section aria-labelledby="notes-heading" className="flex flex-col gap-3">
          <h2 id="notes-heading" className="text-title font-semibold">Notes</h2>
          {notes.isLoading && <Skeleton className="h-20 w-full" />}
          {notes.isError && <Notice tone="critical">Notes could not be loaded.</Notice>}
          {!notes.isLoading && !notes.isError && !list.length && <EmptyState icon={<NotebookPen size={28} />} title="No notes yet" />}
          <ol className="flex flex-col gap-3">
            {list.map((n) => (
              <li key={n.id} className="rounded-lg border border-border bg-surface p-4">
                <p className="mb-2 text-caption text-fg-tertiary">{formatDateTime(n.created_at)} · {ROLE_LABELS[n.author_role] || n.author_role}</p>
                <p className="whitespace-pre-wrap text-body-lg">{n.content}</p>
              </li>
            ))}
          </ol>
        </section>
      </div>

      {canWrite && (
        <Card title="While you write" headingLevel={2} className="self-start lg:sticky lg:top-4">
          {context.isLoading ? <Skeleton className="h-32 w-full" /> : (
            <div className="flex flex-col gap-4">
              <ContextSection title="Medications" items={panel.medications} empty="None recorded" render={(m) => <li key={m.id}>{m.raw_text}</li>} />
              <ContextSection
                title="Allergies"
                items={panel.allergies}
                empty="None recorded: ask the patient"
                render={(a) => <li key={a.id} className="font-medium text-critical">{a.text}</li>}
              />
              <ContextSection title="Prior results" items={panel.priorResults} empty="None recorded" render={(r) => <li key={r.id}>{r.raw_text}</li>} />
              <ContextSection title="History" items={panel.history} empty="None recorded" render={(h) => <li key={h.id}>{h.text}</li>} />
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

NotesTab.propTypes = { patientId: PropTypes.string.isRequired, canWrite: PropTypes.bool.isRequired };
