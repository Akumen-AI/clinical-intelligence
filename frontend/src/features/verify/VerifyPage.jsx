import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ClipboardCheck, FileQuestion } from 'lucide-react';
import { useAuth } from '../../contexts/useAuth';
import { useReviewQueue, useReviewThreshold } from '../../api/queries';
import { hasAccess } from '../../utils/rbac';
import { Button, EmptyState } from '../../design-system';
import { summarizeQueue } from './queueSummary';
import QueuePanel from './QueuePanel';
import DocumentWorkspace from './DocumentWorkspace';

/** Verify: the queue on the left, the chosen document beside it. ?documentId= selects one. */
export default function VerifyPage() {
  const { user } = useAuth();
  const isNurse = hasAccess(user?.role, 'reviewDecide');
  const queue = useReviewQueue();
  const threshold = useReviewThreshold().data?.threshold ?? 0.8;
  const [params] = useSearchParams();
  const documentId = params.get('documentId');
  const [filter, setFilter] = useState('all');
  const [now, setNow] = useState(() => Date.now());
  // An open document needs room to be readable: on narrower screens the queue starts hidden.
  const [queueOpen, setQueueOpen] = useState(() => {
    try {
      const saved = localStorage.getItem('ci.verify.queue');
      if (saved) return saved !== 'hidden';
    } catch { /* fall through */ }
    return window.innerWidth >= 1440;
  });
  const toggleQueue = () => setQueueOpen((open) => {
    try { localStorage.setItem('ci.verify.queue', open ? 'hidden' : 'shown'); } catch { /* ignore */ }
    return !open;
  });

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const items = useMemo(() => queue.data?.items || [], [queue.data]);
  const summary = useMemo(() => (queue.data ? summarizeQueue(items, user?.id, now) : null), [queue.data, items, user?.id, now]);
  const docItems = useMemo(() => items.filter((i) => i.document_id === documentId), [items, documentId]);

  // Once a document is open it stays open, even after its last field is decided and it
  // leaves the server's queue, so the reviewer sees the summary and the way to the next one.
  const [opened, setOpened] = useState({ id: null, items: [] });
  useEffect(() => {
    if (documentId && docItems.length && opened.id !== documentId) setOpened({ id: documentId, items: docItems });
  }, [documentId, docItems, opened.id]);
  const isOpen = documentId && opened.id === documentId;

  const next = summary?.documents.find((d) => d.documentId !== documentId && (!d.claimedBy || d.claimedBy === user?.id));
  const notInQueue = documentId && queue.isSuccess && !docItems.length && !isOpen;

  return (
    <div className="flex h-full min-h-0">
      <QueuePanel
        summary={summary}
        loading={queue.isLoading}
        error={queue.isError}
        onRetry={() => queue.refetch()}
        activeId={documentId}
        userId={user?.id}
        filter={filter}
        onFilter={setFilter}
        now={now}
        // Only a document needs the room: with none open, the queue is the page and always shows.
        collapsed={Boolean(isOpen) && !queueOpen}
        onToggle={isOpen ? toggleQueue : undefined}
      />
      {isOpen ? (
        <DocumentWorkspace
          key={documentId}
          documentId={documentId}
          queueItems={docItems.length ? docItems : opened.items}
          isNurse={isNurse}
          threshold={threshold}
          nextDocumentId={next?.documentId}
        />
      ) : (
        <div className="flex min-w-0 flex-1 items-center justify-center bg-canvas">
          {notInQueue ? (
            <EmptyState
              icon={<FileQuestion size={32} />}
              title="Nothing in this document is waiting for review"
              action={<Button as={Link} to="/verify" variant="primary">Back to the queue</Button>}
            >
              Its values were confident enough to go straight to the record, or someone has already decided them.
            </EmptyState>
          ) : (
            <EmptyState
              icon={<ClipboardCheck size={32} />}
              title={summary?.total ? 'Choose a document from the queue' : 'Nothing to verify'}
              action={next && (
                <Button as={Link} to={`/verify?documentId=${encodeURIComponent(next.documentId)}`} variant="primary">
                  Start with {next.needsPatient ? 'a document that needs a patient' : 'the longest waiting'}
                </Button>
              )}
            >
              {summary?.total
                ? 'Documents without a patient come first, then the longest waiting.'
                : 'When a value needs a person to check it, the document appears here.'}
            </EmptyState>
          )}
        </div>
      )}
    </div>
  );
}
