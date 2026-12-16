import PropTypes from 'prop-types';
import { MetricTile } from '../../design-system';

/** Is the application, its database and background processing working? One tile each. */
export default function HealthTiles({ health }) {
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
}
HealthTiles.propTypes = { health: PropTypes.object.isRequired };
