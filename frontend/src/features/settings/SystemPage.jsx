import { useSystemHealth } from '../../api/queries';
import { Button, Notice } from '../../design-system';
import HealthTiles from '../home/HealthTiles';
import { TileGrid } from '../home/shared';
import { formatDateTime } from '../../utils/time';

/** Is everything running? Checked every minute; refresh for an immediate check. */
export default function SystemPage() {
  const health = useSystemHealth();
  const h = health.data;
  const problems = h ? [!h.api.ok && 'the application', !h.database.ok && 'the database', !h.queue.ok && 'background processing'].filter(Boolean) : [];
  return (
    <div className="mx-auto flex w-full max-w-content flex-col gap-6 px-6 py-8 lg:px-8">
      <header className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-title-lg font-semibold">System health</h1>
          <p className="text-body text-fg-secondary">
            {health.dataUpdatedAt ? `Last checked ${formatDateTime(new Date(health.dataUpdatedAt))}. Checked again every minute.` : 'Checking…'}
          </p>
        </div>
        <Button className="ml-auto" loading={health.isFetching} onClick={() => health.refetch()}>Check now</Button>
      </header>
      {problems.length > 0 && (
        <Notice tone="critical" title={`Problem with ${problems.join(' and ')}`}>
          Documents may not be processed or saved until this is fixed. Check the server logs, or contact the on-call engineer.
        </Notice>
      )}
      <TileGrid><HealthTiles health={health} /></TileGrid>
    </div>
  );
}
