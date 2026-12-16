import PropTypes from 'prop-types';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, RotateCcw, Trash2 } from 'lucide-react';
import { getDocumentFileUrl } from '../../api';
import { useDocumentFields } from '../../api/queries';
import usePageImage from '../../api/usePageImage';
import {
  Badge, Button, ConfidenceBand, Dialog, DocumentPage, Notice, PipelineStepper, Sheet, Skeleton,
} from '../../design-system';
import { formatDateTime } from '../../utils/time';
import { confidenceBand, fieldMeta, summarize } from '../verify/fields';
import { STEPS, documentTypeLabel, stageOf } from './pipeline';

const FIELD_STATUS = {
  auto_passed: ['success', 'Accepted automatically'],
  human_verified: ['success', 'Verified'],
  pending: ['caution', 'To verify'],
  rejected: ['critical', 'Rejected'],
};

/** One document in detail: processing, classification, what was extracted, and the page. */
export default function DocumentSheet({ doc, open, onOpenChange, canDelete, onRetry, retrying, onDelete, deleting }) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fields = useDocumentFields(open && doc ? doc.document_id : null);
  const page = usePageImage(open && doc ? doc.document_id : null);
  if (!doc) return null;
  const stage = stageOf(doc);
  const type = documentTypeLabel(doc.document_type);
  const records = (fields.data?.field_records || []).filter((r) => r.raw_value != null || r.verified_value != null);

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={doc.filename} description={`Received ${formatDateTime(doc.uploaded_at)}`} width={520}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap gap-2">
          {stage.action === 'verify' && (
            <Button as={Link} to={`/verify?documentId=${encodeURIComponent(doc.document_id)}`} variant="primary">
              {stage.outcome === 'patient' ? 'Confirm the patient' : 'Verify fields'}
            </Button>
          )}
          {stage.action === 'retry' && onRetry && (
            <Button variant="primary" icon={<RotateCcw size={16} />} loading={retrying} onClick={() => onRetry(doc)}>Process again</Button>
          )}
          <Button as="a" href={getDocumentFileUrl(doc.document_id)} target="_blank" rel="noreferrer" trailing={<ExternalLink size={14} aria-hidden="true" />}>
            Original file
          </Button>
          {canDelete && (
            <Button variant="danger" className="ml-auto" icon={<Trash2 size={16} />} onClick={() => setConfirmDelete(true)}>Delete</Button>
          )}
        </div>

        {(stage.outcome === 'failed' || stage.outcome === 'manual') && (
          <Notice tone={stage.outcome === 'failed' ? 'critical' : 'caution'} title={stage.outcome === 'failed' ? 'Processing failed' : 'Nothing could be read from this document'}>
            {doc.rejection_reason || 'Try processing it again. If it fails again, rescan the page more clearly.'}
          </Notice>
        )}

        <section aria-labelledby="doc-progress" className="flex flex-col gap-2">
          <h3 id="doc-progress" className="text-label font-semibold uppercase tracking-wide text-fg-tertiary">Progress</h3>
          <PipelineStepper steps={STEPS} step={stage.step} finished={stage.finished} label={stage.label} tone={stage.tone} pathUnknown={stage.pathUnknown} vertical />
        </section>

        <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-2 text-body">
          <dt className="text-label text-fg-secondary">Type</dt>
          <dd className="flex flex-wrap items-center gap-2">
            {type || 'Not classified yet'}
            {type && typeof doc.classification_confidence === 'number' && <ConfidenceBand band={confidenceBand(doc.classification_confidence)} score={doc.classification_confidence} />}
          </dd>
          <dt className="text-label text-fg-secondary">Patient</dt>
          <dd>
            {doc.patient_id
              ? <Link to={`/patients/${encodeURIComponent(doc.patient_id)}`} className="font-medium text-accent">{doc.patient_name || 'Open patient record'}</Link>
              : <Badge tone="critical">Not linked</Badge>}
          </dd>
        </dl>

        <section aria-labelledby="doc-fields" className="flex flex-col gap-2">
          <h3 id="doc-fields" className="text-label font-semibold uppercase tracking-wide text-fg-tertiary">What was read</h3>
          {fields.isLoading && <Skeleton className="h-16 w-full" />}
          {fields.isError && <p className="text-label text-fg-secondary">Extracted values could not be loaded.</p>}
          {!fields.isLoading && !fields.isError && !records.length && <p className="text-label text-fg-secondary">Nothing has been extracted yet.</p>}
          <ul className="flex flex-col divide-y divide-border">
            {records.map((r) => {
              const meta = fieldMeta(r.field_name);
              const [tone, word] = FIELD_STATUS[r.verification_status] || ['neutral', 'Extracted'];
              return (
                <li key={r.field_id} className="flex items-start gap-3 py-2">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium">{meta.label}</span>
                    {summarize(JSON.stringify(r.verified_value ?? r.raw_value), meta, 3).map((line, i) => (
                      <span key={i} className="text-label text-fg-secondary">{line}</span>
                    ))}
                  </span>
                  <Badge tone={tone}>{word}</Badge>
                </li>
              );
            })}
          </ul>
        </section>

        <DocumentPage src={page.url} loading={page.isLoading} error={page.message} alt={`Page 1 of ${doc.filename}`} maxHeight="50vh" />
      </div>

      <Dialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this document?"
        description="It disappears from lists, patient records, reports and answers. The original file, the correction history and the audit trail are kept."
        footer={(
          <>
            <Button onClick={() => setConfirmDelete(false)}>Keep it</Button>
            <Button variant="danger" loading={deleting} icon={<Trash2 size={16} />} onClick={() => { onDelete(doc); setConfirmDelete(false); }}>Delete document</Button>
          </>
        )}
      />
    </Sheet>
  );
}

DocumentSheet.propTypes = {
  doc: PropTypes.object,
  open: PropTypes.bool.isRequired,
  onOpenChange: PropTypes.func.isRequired,
  canDelete: PropTypes.bool,
  onRetry: PropTypes.func,
  retrying: PropTypes.bool,
  onDelete: PropTypes.func,
  deleting: PropTypes.bool,
};
