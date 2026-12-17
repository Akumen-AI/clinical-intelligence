import PropTypes from 'prop-types';
import { useAiRouting, useSystemHealth } from '../../api/queries';
import { Badge, Button, Card, Notice, Skeleton } from '../../design-system';
import HealthTiles from '../home/HealthTiles';
import { TileGrid } from '../home/shared';
import { formatDateTime } from '../../utils/time';

/** Where document AI runs, in words, with the one thing an operator would want to know about each. */
function AiRouting({ routing, loading, error }) {
  if (loading) return <Card title="AI processing"><Skeleton className="h-24 w-full" /></Card>;
  if (error || !routing) return <Card title="AI processing"><p className="text-body text-fg-secondary">AI settings could not be read.</p></Card>;
  const cloudChosen = routing.provider === 'gemini';
  const rows = cloudChosen
    ? [['Document AI', <Badge key="g" tone="caution">Gemini (cloud)</Badge>, 'Document text and page images are sent to Google for reading.']]
    : [
      ['Local model', routing.local_model_reachable
        ? <Badge key="ok" tone="success">{routing.local_model} running</Badge>
        : <Badge key="down" tone="critical">{routing.local_model} not reachable</Badge>,
      routing.local_model_reachable
        ? 'Documents are read on this site.'
        : routing.cloud_permitted
          ? 'Documents are being read by Gemini until the local model is back.'
          : 'Documents are read with built-in rules and more values go to manual review.'],
      ['Cloud fallback', routing.cloud_permitted
        ? <Badge key="on" tone="caution">Allowed</Badge>
        : <Badge key="off" tone="success">Off</Badge>,
      routing.cloud_permitted
        ? 'If the local model stops, document text goes to Google (Gemini).'
        : routing.cloud_key_configured
          ? 'A Gemini key is configured but not used: nothing is sent to Google.'
          : 'Nothing is sent to an outside service.'],
    ];
  rows.push(['Handwriting reading', routing.handwriting_extraction
    ? <Badge key="hw-on" tone="caution">On (Gemini)</Badge>
    : <Badge key="hw-off">Off</Badge>,
  routing.handwriting_extraction ? 'Pages with low OCR confidence are sent to Gemini; its values always go to review.' : 'Handwritten pages go to manual review.']);
  return (
    <Card title="AI processing">
      <dl className="flex flex-col divide-y divide-border">
        {rows.map(([label, badge, note]) => (
          <div key={label} className="grid grid-cols-1 gap-1 py-3 first:pt-0 last:pb-0 sm:grid-cols-[180px_auto_1fr] sm:items-center sm:gap-4">
            <dt className="text-label font-medium text-fg-secondary">{label}</dt>
            <dd>{badge}</dd>
            <dd className="text-body text-fg-secondary">{note}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-caption text-fg-tertiary">Set in the server configuration (AI_PROVIDER, ALLOW_CLOUD_AI_FALLBACK), not on this page.</p>
    </Card>
  );
}
AiRouting.propTypes = { routing: PropTypes.object, loading: PropTypes.bool, error: PropTypes.bool };

/** Is everything running? Checked every minute; refresh for an immediate check. */
export default function SystemPage() {
  const health = useSystemHealth();
  const ai = useAiRouting();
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
      <AiRouting routing={ai.data} loading={ai.isLoading} error={ai.isError} />
    </div>
  );
}
