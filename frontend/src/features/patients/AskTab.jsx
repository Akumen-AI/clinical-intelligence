import PropTypes from 'prop-types';
import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import ReactMarkdown from 'react-markdown';
import { FileText, SearchX } from 'lucide-react';
import { askPatientQuestion } from '../../api';
import { Button, Input, Notice, Spinner, cx } from '../../design-system';

const SUGGESTIONS = ['What medications is the patient taking now?', 'What were the most recent lab results?', 'Why was a medication changed or stopped?'];

const citationLabel = (c) => [c.document_type, c.location].filter(Boolean).join(' · ') || 'Patient document';

/**
 * Questions about this patient, answered only from their own documents. Each answer lists
 * the passages it used; an answer with none says so plainly instead of guessing.
 */
export default function AskTab({ patientId, patientName, onSource }) {
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState('');
  const [conversationId, setConversationId] = useState(null);
  const endRef = useRef(null);

  const ask = useMutation({
    mutationFn: (q) => askPatientQuestion(patientId, q, conversationId),
    onSuccess: (data) => {
      setConversationId(data.conversation_id);
      const cites = data.citations?.length ? data.citations : (data.source_documents || []);
      setMessages((m) => [...m, { role: 'assistant', text: data.answer, citations: cites }]);
    },
    onError: (err) => {
      const status = err.response?.status;
      setMessages((m) => [...m, {
        role: 'error',
        text: status === 429 ? 'Too many questions in a short time. Wait a minute and ask again.' : 'The question could not be answered right now. Try again in a moment.',
      }]);
    },
  });

  useEffect(() => { endRef.current?.scrollIntoView?.({ block: 'end' }); }, [messages, ask.isPending]);

  const submit = (q) => {
    const text = q.trim();
    if (!text || ask.isPending) return;
    setMessages((m) => [...m, { role: 'user', text }]);
    setQuestion('');
    ask.mutate(text);
  };

  return (
    <div className="mx-auto flex max-w-prose flex-col gap-5">
      <Notice tone="info">
        Answers come only from {patientName ? `${patientName}’s` : 'this patient’s'} documents, with the passages used listed under each answer. They are not clinical advice.
      </Notice>

      {!messages.length && (
        <div className="flex flex-col gap-2">
          <p className="text-label text-fg-secondary">You could ask:</p>
          {SUGGESTIONS.map((s) => (
            <button key={s} type="button" onClick={() => submit(s)} className="rounded-md border border-border bg-surface px-3 py-2 text-left text-body hover:border-border-strong">
              {s}
            </button>
          ))}
        </div>
      )}

      <ol aria-live="polite" className="flex flex-col gap-4">
        {messages.map((m, i) => (
          <li key={i} className={cx('flex flex-col gap-2', m.role === 'user' && 'items-end')}>
            {m.role === 'user' && <p className="max-w-[85%] rounded-lg bg-accent-subtle px-3.5 py-2.5 text-body-lg">{m.text}</p>}
            {m.role === 'error' && <Notice tone="critical">{m.text}</Notice>}
            {m.role === 'assistant' && (
              <div className={cx('flex w-full flex-col gap-3 rounded-lg border p-4', m.citations.length ? 'border-border bg-surface' : 'border-dashed border-border-strong bg-canvas')}>
                {!m.citations.length && (
                  <p className="flex items-center gap-2 text-label font-semibold text-fg-secondary"><SearchX size={14} aria-hidden="true" /> No source found in this patient&apos;s documents</p>
                )}
                <div className="flex flex-col gap-2 text-body-lg [&_li]:ml-5 [&_ol]:list-decimal [&_ul]:list-disc">
                  <ReactMarkdown>{m.text}</ReactMarkdown>
                </div>
                {m.citations.length > 0 && (
                  <div className="flex flex-col gap-1.5 border-t border-border pt-3">
                    <p className="text-caption font-semibold uppercase tracking-wide text-fg-tertiary">Sources</p>
                    <ol className="flex flex-col gap-1">
                      {m.citations.map((c, n) => (
                        <li key={`${c.document_id}-${n}`}>
                          <button
                            type="button"
                            onClick={() => onSource({ fieldId: c.source_field_id || null, documentId: c.document_id, quote: c.snippet, title: `Source ${n + 1}`, citationLabel: citationLabel(c) })}
                            className="flex w-full items-start gap-2 rounded-sm px-1 py-1 text-left hover:bg-surface-sunken"
                          >
                            <span className="mt-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-sm bg-info-subtle px-1 text-caption font-semibold text-info">{n + 1}</span>
                            <span className="flex min-w-0 flex-col">
                              <span className="flex items-center gap-1 text-label font-medium"><FileText size={12} aria-hidden="true" />{citationLabel(c)}</span>
                              <span className="line-clamp-2 text-caption text-fg-secondary">{c.snippet}</span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>
            )}
          </li>
        ))}
        {ask.isPending && <li role="status" className="flex items-center gap-2 text-fg-secondary"><Spinner size={16} /> Reading the patient&apos;s documents…</li>}
      </ol>
      <div ref={endRef} />

      <form onSubmit={(e) => { e.preventDefault(); submit(question); }} className="sticky bottom-0 flex gap-2 border-t border-border bg-canvas py-3">
        <label htmlFor="ask-question" className="sr-only">Ask about this patient</label>
        <Input id="ask-question" value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask about this patient’s record" />
        <Button type="submit" variant="primary" disabled={!question.trim()} loading={ask.isPending}>Ask</Button>
        {messages.length > 0 && <Button onClick={() => { setMessages([]); setConversationId(null); }}>New conversation</Button>}
      </form>
    </div>
  );
}

AskTab.propTypes = { patientId: PropTypes.string.isRequired, patientName: PropTypes.string, onSource: PropTypes.func.isRequired };
