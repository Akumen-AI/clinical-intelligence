import PropTypes from 'prop-types';
import { ExternalLink } from 'lucide-react';
import { getDocumentFileUrl } from '../../api';
import { useValueSource } from '../../api/queries';
import usePageImage from '../../api/usePageImage';
import { ConfidenceBand, DocumentPage, Notice, Sheet, Spinner } from '../../design-system';
import { formatDate, formatDateTime } from '../../utils/time';
import { confidenceBand, fieldMeta, summarize } from '../verify/fields';

const STATUS = {
  human_verified: (s) => ({ tone: 'success', text: s.verified_by ? `Verified by ${s.verified_by}${s.verified_at ? `, ${formatDateTime(s.verified_at)}` : ''}` : 'Verified by a person' }),
  auto_passed: () => ({ tone: 'info', text: 'Accepted automatically: the extraction was confident enough to skip review.' }),
  pending: () => ({ tone: 'caution', text: 'Waiting for verification. Treat this value with care until a person has checked it.' }),
  rejected: () => ({ tone: 'critical', text: 'Rejected by a reviewer. It should not appear in the record; tell an administrator.' }),
};

/** Page 1 of a document with one region outlined. */
function PageWithHighlight({ documentId, box, label }) {
  const page = usePageImage(documentId);
  return (
    <DocumentPage
      src={page.url}
      loading={page.isLoading}
      error={page.message}
      box={box}
      alt={`Page 1 of the source document${box ? `, ${label ? label.toLowerCase() : 'the value'} outlined` : ''}`}
    />
  );
}
PageWithHighlight.propTypes = { documentId: PropTypes.string.isRequired, box: PropTypes.object, label: PropTypes.string };

/**
 * Where a value came from: the document, its place on the page, how sure the extraction was,
 * and who verified it. `fieldId` names the extracted field; a citation without one shows the
 * quoted passage and the document instead.
 */
export default function SourceSheet({ open, onOpenChange, patientId, fieldId, documentId, title = 'Source', quote, citationLabel }) {
  const source = useValueSource(open ? patientId : null, open ? fieldId : null);
  const s = source.data;
  const docId = s?.document_id || documentId;
  const meta = s ? fieldMeta(s.field_name) : null;
  const status = s ? (STATUS[s.verification_status] || STATUS.pending)(s) : null;
  const corrected = s?.verified_value != null && JSON.stringify(s.verified_value) !== JSON.stringify(s.value);

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={s ? `${s.filename} · uploaded ${formatDate(s.uploaded_at)}` : citationLabel}
      width={480}
    >
      <div className="flex flex-col gap-4">
        {fieldId && source.isLoading && <p role="status" className="flex items-center gap-2 text-fg-secondary"><Spinner size={16} /> Finding the source…</p>}
        {fieldId && source.isError && <Notice tone="critical">The source of this value could not be loaded.</Notice>}

        {s && (
          <>
            <Notice tone={status.tone}>{status.text}</Notice>
            <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-2 text-body">
              <dt className="text-label text-fg-secondary">Field</dt>
              <dd>{meta.label}</dd>
              <dt className="text-label text-fg-secondary">{corrected ? 'As corrected' : 'As read'}</dt>
              <dd className="flex flex-col">
                {summarize(JSON.stringify(corrected ? s.verified_value : s.value), meta, 6).map((line, i) => <span key={i}>{line}</span>)}
              </dd>
              {corrected && (
                <>
                  <dt className="text-label text-fg-secondary">Originally read</dt>
                  <dd className="flex flex-col text-fg-secondary line-through decoration-fg-tertiary">
                    {summarize(JSON.stringify(s.value), meta, 6).map((line, i) => <span key={i}>{line}</span>)}
                  </dd>
                </>
              )}
              {typeof s.confidence_score === 'number' && (
                <>
                  <dt className="text-label text-fg-secondary">Extraction</dt>
                  <dd><ConfidenceBand band={confidenceBand(s.confidence_score)} score={s.confidence_score} /></dd>
                </>
              )}
            </dl>
          </>
        )}

        {quote && (
          <figure className="flex flex-col gap-1">
            <figcaption className="text-label text-fg-secondary">Passage used for the answer</figcaption>
            <blockquote className="rounded-sm border-l-4 border-accent bg-surface-sunken px-3 py-2 font-mono text-label text-fg">{quote}</blockquote>
          </figure>
        )}

        {docId && (
          <>
            <PageWithHighlight documentId={docId} box={s?.bounding_box || null} label={meta?.label} />
            {s && !s.bounding_box && <p className="text-caption text-fg-tertiary">Its exact place on the page was not recorded.</p>}
            <a href={getDocumentFileUrl(docId)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 self-start text-label font-medium text-accent">
              Open the original file <ExternalLink size={12} aria-hidden="true" />
            </a>
          </>
        )}
      </div>
    </Sheet>
  );
}

SourceSheet.propTypes = {
  open: PropTypes.bool.isRequired,
  onOpenChange: PropTypes.func.isRequired,
  patientId: PropTypes.string.isRequired,
  fieldId: PropTypes.string,
  documentId: PropTypes.string,
  title: PropTypes.string,
  quote: PropTypes.string,
  citationLabel: PropTypes.string,
};
