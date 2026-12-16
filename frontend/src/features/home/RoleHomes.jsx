import PropTypes from 'prop-types';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, LineChart, UserCog, Users } from 'lucide-react';
import {
  useAuditLog, useDashboardDepartments, useDepartmentDashboard, useDocuments, usePatients,
  useReviewQueue, useSystemHealth,
} from '../../api/queries';
import { summarizeQueue } from '../verify/queueSummary';
import { getPatientPath, hasAccess } from '../../utils/rbac';
import { formatDate, formatDateTime } from '../../utils/time';
import { Button, Card, DataTable, EmptyState, Field, MetricTile, Notice, Select } from '../../design-system';
import { AttentionList, HomeHeader, LoadError, QueueTiles, TileGrid } from './shared';
import { formatMetric, humanizeAction, isFailed } from './homeData';

const userShape = PropTypes.shape({ id: PropTypes.string, role: PropTypes.string, department_access: PropTypes.array });

const useQueueSummary = (user, enabled = true) => {
  const queue = useReviewQueue({ enabled });
  return { ...queue, summary: queue.data ? summarizeQueue(queue.data.items, user?.id) : null };
};

/** Nurse: verify the queue, highest-risk first; retry what failed. */
export function NurseHome({ user }) {
  const queue = useQueueSummary(user);
  const docs = useDocuments();
  const failed = (docs.data || []).filter(isFailed);
  const s = queue.summary;
  const subtitle = (!s ? 'Loading your queue…' : s.total
    ? `${s.total} document${s.total === 1 ? ' is' : 's are'} waiting for verification.${s.needsPatient ? ' Start with the ones that need a patient.' : ''}`
    : 'Nothing is waiting for verification.');
  return (
    <>
      <HomeHeader subtitle={subtitle} />
      {queue.isError && <LoadError what="The verification queue" onRetry={queue.refetch} />}
      <TileGrid><QueueTiles summary={s} loading={queue.isLoading} /></TileGrid>
      <AttentionList summary={s} failedDocuments={failed} loading={queue.isLoading || docs.isLoading} />
    </>
  );
}
NurseHome.propTypes = { user: userShape };

/** Doctor: the patients assigned to them. */
export function DoctorHome({ user }) {
  const patients = usePatients();
  const queue = useQueueSummary(user);
  const list = patients.data || [];
  const subtitle = (patients.isLoading ? 'Loading your patients…' : `You can see ${list.length} patient record${list.length === 1 ? '' : 's'}.`);
  return (
    <>
      <HomeHeader subtitle={subtitle} />
      <TileGrid>
        <MetricTile label="Your patients" value={list.length} note="Open the patient list" tone="accent" to="/patients" loading={patients.isLoading} />
        <QueueTiles summary={queue.summary} loading={queue.isLoading} readOnly />
      </TileGrid>
      {patients.isError && <LoadError what="Your patients" onRetry={patients.refetch} />}
      <Card title="Your patients" flush actions={<Button as={Link} to="/insights/reports" size="sm" icon={<LineChart size={14} />}>Reports</Button>}>
        <DataTable
          caption="Patients you can see"
          rowKey={(p) => p.patient_id}
          loading={patients.isLoading}
          initialSort={{ key: 'name', dir: 'asc' }}
          rows={list.slice(0, 25)}
          columns={[
            { key: 'name', header: 'Name', sortable: true, render: (p) => <Link to={getPatientPath(user?.role, p.patient_id)} className="font-medium text-accent">{p.name || 'Unnamed patient'}</Link> },
            { key: 'mrn', header: 'MRN', sortable: true, render: (p) => <span className="font-mono text-label">{p.mrn || '—'}</span> },
            { key: 'dob', header: 'Date of birth', sortable: true, render: (p) => formatDate(p.dob) || '—' },
            { key: 'sex', header: 'Sex', render: (p) => p.sex || '—' },
          ]}
          empty={<EmptyState icon={<Users size={28} />} title="No patients assigned yet">An administrator assigns patients to your account.</EmptyState>}
        />
      </Card>
    </>
  );
}
DoctorHome.propTypes = { user: userShape };

const HealthTiles = ({ health }) => {
  const h = health.data;
  const queue = h?.queue;
  const eager = queue?.data?.mode === 'eager';
  return (
    <>
      <MetricTile label="Application" value={!h ? null : h.api.ok ? 'Running' : 'Not responding'} tone={h && !h.api.ok ? 'critical' : 'success'} note={h && (h.api.ok ? 'Responding normally' : 'Check the API service')} loading={health.isLoading} />
      <MetricTile label="Database" value={!h ? null : h.database.ok ? 'Connected' : 'Unavailable'} tone={h && !h.database.ok ? 'critical' : 'success'} note={h && (h.database.ok ? 'Reads and writes working' : 'Records cannot be saved')} loading={health.isLoading} />
      <MetricTile
        label="Background processing"
        value={!queue ? null : !queue.ok ? 'Unavailable' : eager ? 'In-process' : `${queue.data?.queue_length ?? 0} waiting`}
        tone={queue && !queue.ok ? 'critical' : eager ? 'caution' : 'success'}
        note={queue && (!queue.ok ? 'Uploads will not be processed' : eager ? 'Development mode: jobs are not durable' : 'Workers are taking jobs')}
        loading={health.isLoading}
      />
    </>
  );
};
HealthTiles.propTypes = { health: PropTypes.object.isRequired };

/** Hospital admin: is the system healthy, is the queue moving, what needs a decision. */
export function AdminHome({ user }) {
  const health = useSystemHealth();
  const queue = useQueueSummary(user);
  const docs = useDocuments();
  const failed = (docs.data || []).filter(isFailed);
  const h = health.data;
  const allOk = h && h.api.ok && h.database.ok && h.queue.ok;
  const subtitle = (!h ? 'Checking the system…' : allOk ? 'All services are running.' : 'A service needs attention.');
  return (
    <>
      <HomeHeader subtitle={subtitle} />
      <TileGrid><HealthTiles health={health} /></TileGrid>
      <TileGrid><QueueTiles summary={queue.summary} loading={queue.isLoading} readOnly /></TileGrid>
      <AttentionList summary={queue.summary} failedDocuments={failed} loading={queue.isLoading || docs.isLoading} />
      <div className="flex flex-wrap gap-2">
        <Button as={Link} to="/insights" icon={<LineChart size={16} />}>Dashboards</Button>
        <Button as={Link} to="/settings/users" icon={<UserCog size={16} />}>Users &amp; access</Button>
      </div>
    </>
  );
}
AdminHome.propTypes = { user: userShape };

/** Department head: their department's figures for the last 30 days. */
export function DepartmentHeadHome() {
  const depts = useDashboardDepartments();
  const list = depts.data?.departments || [];
  const [chosen, setChosen] = useState(null);
  const department = chosen || list[0] || null;
  const dash = useDepartmentDashboard(department);
  const subtitle = (department ? `${department}, all recorded visits.` : depts.isLoading ? 'Loading your departments…' : 'No departments are assigned to you yet.');

  if (!depts.isLoading && !list.length) {
    return (
      <>
        <HomeHeader subtitle={subtitle} />
        <Notice tone="info" title="No departments assigned">Ask a hospital administrator to give you access to your department.</Notice>
      </>
    );
  }
  return (
    <>
      <HomeHeader subtitle={subtitle} />
      {list.length > 1 && (
        <Field label="Department" className="max-w-xs">
          <Select value={department || ''} onChange={(e) => setChosen(e.target.value)}>
            {list.map((d) => <option key={d} value={d}>{d}</option>)}
          </Select>
        </Field>
      )}
      {dash.isError && <LoadError what="Department figures" onRetry={dash.refetch} />}
      <TileGrid>
        {(dash.data?.metrics || (dash.isLoading ? [{ key: 'a' }, { key: 'b' }, { key: 'c' }] : [])).map((m) => (
          <MetricTile
            key={m.key}
            label={m.label || ' '}
            value={m.available === false ? 'Not available' : formatMetric(m.value, m.unit)}
            unit={m.available === false ? null : m.unit}
            note={m.available === false ? m.note : undefined}
            tone={m.available === false ? 'caution' : 'neutral'}
            to="/insights"
            loading={dash.isLoading}
          />
        ))}
      </TileGrid>
      <div><Button as={Link} to="/insights/reports" icon={<LineChart size={16} />}>Reports and schedules</Button></div>
    </>
  );
}

/** Compliance: what has happened recently, every AI action and human correction. */
export function ComplianceHome() {
  const audit = useAuditLog(15);
  const subtitle = ('Every AI action and every human correction is recorded with its source.');
  return (
    <>
      <HomeHeader subtitle={subtitle} />
      {audit.isError && <LoadError what="The audit log" onRetry={audit.refetch} />}
      <Card title="Recent audit events" flush>
        <DataTable
          caption="Most recent audit events"
          rowKey={(e) => e.log_id}
          loading={audit.isLoading}
          rows={audit.data || []}
          columns={[
            { key: 'timestamp', header: 'When', render: (e) => <span className="whitespace-nowrap">{formatDateTime(e.timestamp)}</span> },
            { key: 'action_type', header: 'What happened', render: (e) => humanizeAction(e.action_type) },
            { key: 'target_entity', header: 'Record', render: (e) => <span className="font-mono text-label">{e.target_entity}</span> },
            { key: 'actor_user_id', header: 'By user', render: (e) => <span className="font-mono text-label" title={e.actor_user_id}>{String(e.actor_user_id).slice(0, 8)}</span> },
          ]}
          empty={<EmptyState title="No audit events yet" />}
        />
      </Card>
      <div><Button as={Link} to="/policies" icon={<BookOpen size={16} />}>Policy library</Button></div>
    </>
  );
}

/** IT: service health and policy ingestion. */
export function ItHome({ user }) {
  const health = useSystemHealth();
  const h = health.data;
  const subtitle = (!h ? 'Checking the system…' : h.api.ok && h.database.ok && h.queue.ok ? 'All services are running.' : 'A service needs attention.');
  return (
    <>
      <HomeHeader subtitle={subtitle} />
      <TileGrid><HealthTiles health={health} /></TileGrid>
      {hasAccess(user?.role, 'policyUpload') && (
        <div><Button as={Link} to="/policies" icon={<BookOpen size={16} />}>Upload and re-index policies</Button></div>
      )}
    </>
  );
}
ItHome.propTypes = { user: userShape };
