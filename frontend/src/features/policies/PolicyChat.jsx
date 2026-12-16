import PropTypes from 'prop-types';
import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import ReactMarkdown from 'react-markdown';
import { BookOpen, SearchX } from 'lucide-react';
import { askPolicy } from '../../api';
import { Button, Input, Notice, Spinner, cx } from '../../design-system';
import { policyTitle } from './policyData';

// The backend's wording when no policy supports an answer (app/services/policy_rag_service.py).
const NO_ANSWER = 'no grounded answer found';
const SUGGESTIONS = ['What must a shift handoff include?', 'How much notice do I need for annual leave?', 'When is pre-authorisation needed for an MRI?'];


/**
 * Questions about hospital policy, answered only from the policy library (never from
 * patient records). Each answer names the policy and section it came from.
 */
export default function PolicyChat({ onOpenSource, compact = false }) {
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState('');
  const endRef = useRef(null);
  const ask = useMutation({
    mutationFn: (q) => askPolicy(q),
    onSuccess: (data) => {
      const grounded = !String(data.answer || '').toLowerCase().includes(NO_ANSWER);
      // Sections are de-duplicated; when nothing supports an answer they are not shown as its sources.
      const seen = new Set();
      const sources = grounded ? (data.citations || []).filter((c) => {
        const key = `${c.document_id}#${c.section_heading || ''}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }) : [];
      setMessages((m) => [...m, { role: 'assistant', text: data.answer, grounded, sources }]);
    },
    onError: (err) => setMessages((m) => [...m, {
      role: 'error',
      text: err?.response?.status === 429 ? 'Too many questions in a minute. Wait a moment and ask again.' : 'The policy assistant is not available right now. Try again shortly.',
    }]),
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
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      {!messages.length && (
        <div className="flex flex-col gap-2">
          <p className="text-label text-fg-secondary">Answers come only from the hospital policy library, with the policy and section named. Patient records are never searched here.</p>
          {!compact && <p className="text-label text-fg-secondary">You could ask:</p>}
          {SUGGESTIONS.map((s) => (
            <button key={s} type="button" onClick={() => submit(s)} className="rounded-md border border-border bg-surface px-3 py-2 text-left text-body hover:border-border-strong">{s}</button>
          ))}
        </div>
      )}
      <ol aria-live="polite" className="flex flex-col gap-4">
        {messages.map((m, i) => (
          <li key={i} className={cx('flex flex-col gap-2', m.role === 'user' && 'items-end')}>
            {m.role === 'user' && <p className="max-w-[85%] rounded-lg bg-accent-subtle px-3.5 py-2.5 text-body-lg">{m.text}</p>}
            {m.role === 'error' && <Notice tone="critical">{m.text}</Notice>}
            {m.role === 'assistant' && (
              <div className={cx('flex w-full flex-col gap-3 rounded-lg border p-4', m.grounded ? 'border-border bg-surface' : 'border-dashed border-border-strong bg-canvas')}>
                {!m.grounded && (
                  <p className="flex items-center gap-2 text-label font-semibold text-fg-secondary">
                    <SearchX size={14} aria-hidden="true" /> No policy covers this. Ask your manager, or browse the library.
                  </p>
                )}
                {m.grounded && (
                  <div className="flex flex-col gap-2 text-body-lg [&_li]:ml-5 [&_ol]:list-decimal [&_ul]:list-disc">
                    <ReactMarkdown>{m.text}</ReactMarkdown>
                  </div>
                )}
                {m.sources.length > 0 && (
                  <div className="flex flex-col gap-1 border-t border-border pt-3">
                    <p className="text-caption font-semibold uppercase tracking-wide text-fg-tertiary">From</p>
                    <ul className="flex flex-col gap-1">
                      {m.sources.map((c) => (
                        <li key={`${c.document_id}#${c.section_heading}`}>
                          <button
                            type="button"
                            onClick={() => onOpenSource({ filename: c.document_id, title: policyTitle(c.document_id), section: c.section_heading })}
                            className="flex w-full items-start gap-2 rounded-sm px-1 py-1 text-left hover:bg-surface-sunken"
                          >
                            <BookOpen size={14} className="mt-0.5 shrink-0 text-fg-tertiary" aria-hidden="true" />
                            <span className="flex min-w-0 flex-col">
                              <span className="text-label font-medium text-accent">{policyTitle(c.document_id)}</span>
                              {c.section_heading && <span className="text-caption text-fg-secondary">{c.section_heading}</span>}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </li>
        ))}
        {ask.isPending && <li role="status" className="flex items-center gap-2 text-fg-secondary"><Spinner size={16} /> Searching the policies…</li>}
      </ol>
      <div ref={endRef} />
      <form onSubmit={(e) => { e.preventDefault(); submit(question); }} className="sticky bottom-0 mt-auto flex gap-2 border-t border-border bg-inherit py-3">
        <label htmlFor={compact ? 'policy-question-sheet' : 'policy-question'} className="sr-only">Ask about hospital policy</label>
        <Input id={compact ? 'policy-question-sheet' : 'policy-question'} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask about a policy or procedure" />
        <Button type="submit" variant="primary" disabled={!question.trim()} loading={ask.isPending}>Ask</Button>
      </form>
    </div>
  );
}

PolicyChat.propTypes = { onOpenSource: PropTypes.func.isRequired, compact: PropTypes.bool };
