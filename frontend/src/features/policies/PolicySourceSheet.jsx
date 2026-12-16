import PropTypes from 'prop-types';
import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { fetchPolicySource } from '../../api';
import { Notice, Sheet, Spinner } from '../../design-system';

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

/** A policy document, opened at the section an answer came from (highlighted). */
export default function PolicySourceSheet({ open, onOpenChange, filename, title, section }) {
  const source = useQuery({
    queryKey: ['policy', 'source', filename],
    queryFn: () => fetchPolicySource(filename),
    enabled: open && Boolean(filename),
    staleTime: 5 * 60_000,
  });
  const bodyRef = useRef(null);

  useEffect(() => {
    if (!source.data || !section || !bodyRef.current) return;
    const target = norm(section);
    const heading = [...bodyRef.current.querySelectorAll('h1,h2,h3,h4')]
      .find((h) => norm(h.textContent) === target || norm(h.textContent).startsWith(target));
    bodyRef.current.querySelectorAll('[data-cited]').forEach((el) => el.removeAttribute('data-cited'));
    if (heading) {
      heading.setAttribute('data-cited', 'true');
      heading.scrollIntoView?.({ block: 'start' });
    }
  }, [source.data, section]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={title || filename || 'Policy'} description={section ? `Opened at: ${section}` : filename} width={640}>
      {source.isLoading && <p role="status" className="flex items-center gap-2 text-fg-secondary"><Spinner size={16} /> Opening the policy…</p>}
      {source.isError && <Notice tone="critical">This policy could not be opened.</Notice>}
      {source.data && (
        <article
          ref={bodyRef}
          className="flex flex-col gap-3 text-body-lg [&_[data-cited]]:-mx-2 [&_[data-cited]]:rounded-sm [&_[data-cited]]:bg-accent-subtle [&_[data-cited]]:px-2 [&_h1]:text-title-lg [&_h1]:font-semibold [&_h2]:mt-4 [&_h2]:text-title [&_h2]:font-semibold [&_h3]:font-semibold [&_li]:ml-5 [&_ol]:list-decimal [&_table]:text-label [&_td]:border [&_td]:border-border [&_td]:px-2 [&_th]:border [&_th]:border-border [&_th]:px-2 [&_ul]:list-disc"
        >
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{source.data}</ReactMarkdown>
        </article>
      )}
    </Sheet>
  );
}

PolicySourceSheet.propTypes = {
  open: PropTypes.bool.isRequired,
  onOpenChange: PropTypes.func.isRequired,
  filename: PropTypes.string,
  title: PropTypes.string,
  section: PropTypes.string,
};
