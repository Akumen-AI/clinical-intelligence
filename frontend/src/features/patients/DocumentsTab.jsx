import PropTypes from 'prop-types';
import { ExternalLink, FileText } from 'lucide-react';
import { getDocumentFileUrl } from '../../api';
import { Button, Card, DataTable, EmptyState } from '../../design-system';
import { formatDateTime } from '../../utils/time';

const typeLabel = (t) => (t ? String(t).replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : 'Not classified');

/** Every document filed to this patient, newest first. */
export default function DocumentsTab({ documents, onSource }) {
  return (
    <Card flush>
      <DataTable
        caption="Documents for this patient"
        rowKey={(d) => d.document_id}
        rows={documents}
        initialSort={{ key: 'uploaded_at', dir: 'desc' }}
        density="comfortable"
        columns={[
          { key: 'filename', header: 'Document', sortable: true, render: (d) => <span className="font-medium">{d.filename}</span> },
          { key: 'document_type', header: 'Type', sortable: true, render: (d) => typeLabel(d.document_type) },
          { key: 'uploaded_at', header: 'Received', sortable: true, render: (d) => formatDateTime(d.uploaded_at) },
          {
            key: 'actions', header: <span className="sr-only">Actions</span>, align: 'right',
            render: (d) => (
              <span className="inline-flex gap-2">
                <Button size="sm" onClick={() => onSource({ documentId: d.document_id, title: d.filename })}>View page</Button>
                <Button size="sm" variant="ghost" as="a" href={getDocumentFileUrl(d.document_id)} target="_blank" rel="noreferrer" trailing={<ExternalLink size={12} aria-hidden="true" />}>
                  Original
                </Button>
              </span>
            ),
          },
        ]}
        empty={<EmptyState icon={<FileText size={28} />} title="No documents filed to this patient yet" />}
      />
    </Card>
  );
}

DocumentsTab.propTypes = { documents: PropTypes.array.isRequired, onSource: PropTypes.func.isRequired };
