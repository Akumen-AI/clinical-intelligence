import { useCallback, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { ShieldOff, UserX } from 'lucide-react';
import { useAuth } from '../../contexts/useAuth';
import { usePatientRecords } from '../../api/queries';
import { hasAccess } from '../../utils/rbac';
import { AllergyStrip, Button, EmptyState, Notice, PatientHeader, Skeleton, cx } from '../../design-system';
import { formatDate, parseServerDate } from '../../utils/time';
import NotAllowed from '../../app/NotAllowed';
import { ageFrom, allergyState } from './patientData';
import SourceSheet from './SourceSheet';
import SummaryTab from './SummaryTab';
import TimelineTab from './TimelineTab';
import DocumentsTab from './DocumentsTab';
import NotesTab from './NotesTab';
import AskTab from './AskTab';

const TABS = [
  { id: 'summary', label: 'Summary' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'documents', label: 'Documents' },
  { id: 'notes', label: 'Notes' },
  { id: 'ask', label: 'Ask', key: 'patientQA' },
];
// Earlier addresses for the same views.
const ALIASES = { dashboard: 'summary' };

/**
 * One patient's record: identity and allergies always in view, then Summary, Timeline,
 * Documents, Notes and (for doctors) Ask. Every value opens the document it came from.
 */
export default function PatientWorkspace() {
  const { patientId, tab: rawTab } = useParams();
  const { user } = useAuth();
  const records = usePatientRecords(patientId);
  const [source, setSource] = useState(null);
  const openSource = useCallback((s) => setSource(s), []);

  const tab = ALIASES[rawTab] || rawTab || 'summary';
  const base = `/patients/${encodeURIComponent(patientId)}`;
  if (ALIASES[rawTab]) return <Navigate to={tab === 'summary' ? base : `${base}/${tab}`} replace />;
  const known = TABS.find((t) => t.id === tab);
  if (!known) return <Navigate to={base} replace />;
  const tabs = TABS.filter((t) => !t.key || hasAccess(user?.role, t.key));

  const status = records.error?.response?.status;
  if (records.isError) {
    return status === 403 ? (
      <EmptyState spacious icon={<ShieldOff size={32} />} title="You do not have access to this patient" action={<Button as={Link} to="/patients" variant="primary">Back to patients</Button>}>
        Access to each patient is granted by a hospital administrator.
      </EmptyState>
    ) : (
      <EmptyState spacious icon={<UserX size={32} />} title={status === 404 ? 'This patient does not exist' : 'The record could not be loaded'} action={<Button as={Link} to="/patients" variant="primary">Back to patients</Button>}>
        {status === 404 ? 'The link may be out of date.' : 'Try again in a moment.'}
      </EmptyState>
    );
  }

  const data = records.data;
  const patient = data?.patient;
  const docs = data?.documents || [];
  const latest = docs.map((d) => parseServerDate(d.uploaded_at)).filter(Boolean).sort((a, b) => b - a)[0];

  return (
    <div className="flex min-h-full flex-col">
      {records.isLoading ? (
        <div className="flex flex-col gap-3 border-b border-border bg-surface px-6 py-4">
          <Skeleton className="h-6 w-64" />
          <Skeleton className="h-4 w-96" />
          <Skeleton className="h-9 w-full" />
        </div>
      ) : (
        <PatientHeader
          name={patient.name}
          sex={patient.sex}
          age={ageFrom(patient.dob)}
          dob={formatDate(patient.dob) || patient.dob}
          mrn={patient.mrn || patient.patient_number}
          meta={docs.length ? `From ${docs.length} document${docs.length === 1 ? '' : 's'}${latest ? `, latest ${formatDate(latest)}` : ''}` : 'No documents yet'}
        >
          <AllergyStrip state={allergyState(data.allergies)} />
          {patient.duplicate_of && (
            <Notice tone="caution" title="Possible duplicate record">
              Another record may describe the same person. Ask an administrator to reconcile them before relying on this one.
            </Notice>
          )}
          <nav aria-label="Patient record" className="-mb-px flex gap-1">
            {tabs.map((t) => {
              const current = t.id === tab;
              return (
                <Link
                  key={t.id}
                  to={t.id === 'summary' ? base : `${base}/${t.id}`}
                  aria-current={current ? 'page' : undefined}
                  className={cx(
                    'flex h-10 items-center border-b-2 px-3 text-body no-underline transition-colors duration-fast',
                    current ? 'border-accent font-semibold text-fg' : 'border-transparent text-fg-secondary hover:text-fg',
                  )}
                >
                  {t.label}
                </Link>
              );
            })}
          </nav>
        </PatientHeader>
      )}

      <div className="mx-auto w-full max-w-content flex-1 px-6 py-6">
        {known.key && !hasAccess(user?.role, known.key) ? <NotAllowed /> : records.isLoading ? null : (
          <>
            {tab === 'summary' && <SummaryTab records={data} onSource={openSource} documentsHref={`${base}/documents`} />}
            {tab === 'timeline' && <TimelineTab patientId={patientId} onSource={openSource} />}
            {tab === 'documents' && <DocumentsTab documents={docs} onSource={openSource} />}
            {tab === 'notes' && <NotesTab patientId={patientId} canWrite={['doctor', 'nurse'].includes(String(user?.role).toLowerCase())} />}
            {tab === 'ask' && <AskTab patientId={patientId} patientName={patient.name} onSource={openSource} />}
          </>
        )}
      </div>

      <SourceSheet
        open={Boolean(source)}
        onOpenChange={(o) => { if (!o) setSource(null); }}
        patientId={patientId}
        {...(source || {})}
      />
    </div>
  );
}
