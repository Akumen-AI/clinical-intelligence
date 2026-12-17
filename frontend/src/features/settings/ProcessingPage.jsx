import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { updateThresholdConfig, updateWatchedFolderConfig } from '../../api';
import { queryKeys, useReviewThreshold, useWatchedFolder } from '../../api/queries';
import { Button, Card, Dialog, Field, Input, Notice, Skeleton, useToast } from '../../design-system';
import BedNumbers from './BedNumbers';

const detail = (err, fallback) => (typeof err?.response?.data?.detail === 'string' ? err.response.data.detail : fallback);
const SOURCES = { db: 'set here', env: 'from the server configuration' };

/** How documents are processed (confidence threshold, scanner folder), and the bed numbers occupancy is measured against. */
export default function ProcessingPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const threshold = useReviewThreshold();
  const folder = useWatchedFolder();

  const current = threshold.data ? Math.round(threshold.data.threshold * 100) : null;
  const [percent, setPercent] = useState('');
  const [confirmLower, setConfirmLower] = useState(false);
  const [savingT, setSavingT] = useState(false);
  const [errorT, setErrorT] = useState(null);
  useEffect(() => { if (current != null) setPercent(String(current)); }, [current]);
  const value = Number(percent);
  const validT = Number.isInteger(value) && value >= 50 && value <= 99;

  const saveThreshold = async () => {
    setSavingT(true);
    setErrorT(null);
    try {
      await updateThresholdConfig(value / 100);
      queryClient.invalidateQueries({ queryKey: queryKeys.reviewThreshold });
      toast({ title: `Threshold set to ${value}%`, tone: 'success' });
    } catch (err) {
      setErrorT(detail(err, 'The threshold was not saved.'));
    } finally {
      setSavingT(false);
      setConfirmLower(false);
    }
  };

  const [path, setPath] = useState('');
  const [savingF, setSavingF] = useState(false);
  const [errorF, setErrorF] = useState(null);
  useEffect(() => { if (folder.data) setPath(folder.data.path || ''); }, [folder.data]);
  const saveFolder = async (e) => {
    e.preventDefault();
    setSavingF(true);
    setErrorF(null);
    try {
      await updateWatchedFolderConfig(path.trim());
      queryClient.invalidateQueries({ queryKey: ['config', 'watched-folder'] });
      toast({ title: 'Watch folder saved', tone: 'success' });
    } catch (err) {
      setErrorF(detail(err, 'The folder was not saved.'));
    } finally {
      setSavingF(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-prose flex-col gap-6 px-6 py-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-title-lg font-semibold">Processing</h1>
        <p className="text-body text-fg-secondary">How uploaded documents become patient records. Changes are audited.</p>
      </header>

      <Card title="Verification threshold">
        <div className="flex flex-col gap-4">
          <p className="text-body text-fg-secondary">
            Values read with less confidence than this go to Verify for a nurse to check. Values at or above it go into the record
            without a person looking at them.
          </p>
          {threshold.isLoading ? <Skeleton className="h-9 w-40" /> : (
            <form onSubmit={(e) => { e.preventDefault(); if (value < current) setConfirmLower(true); else saveThreshold(); }} className="flex flex-col gap-3">
              {errorT && <Notice tone="critical">{errorT}</Notice>}
              <div className="flex items-end gap-3">
                <Field label="Threshold (%)" error={percent && !validT ? 'Enter a whole number from 50 to 99.' : undefined} className="w-40">
                  <Input type="number" inputMode="numeric" min={50} max={99} step={1} value={percent} onChange={(e) => setPercent(e.target.value)} />
                </Field>
                <Button type="submit" variant="primary" disabled={!validT || value === current} loading={savingT}>Save</Button>
              </div>
              <p className="-mt-1 text-caption text-fg-tertiary">Between 50 and 99. Now {current}%, {SOURCES[threshold.data?.source] || 'currently in use'}.</p>
              {validT && value !== current && (
                <Notice tone={value < current ? 'caution' : 'info'}>
                  {value < current
                    ? `Fewer values will be checked by a person: those read with ${value}–${current - 1}% confidence will go straight into the record.`
                    : `More values will go to Verify: those read with ${current}–${value - 1}% confidence will now need a nurse.`}
                </Notice>
              )}
            </form>
          )}
        </div>
      </Card>

      <Card title="Scanner watch folder">
        <form onSubmit={saveFolder} className="flex flex-col gap-3">
          <p className="text-body text-fg-secondary">A folder on the server that the scanner saves into. New files there are picked up and processed like uploads.</p>
          {errorF && <Notice tone="critical">{errorF}</Notice>}
          {folder.isLoading ? <Skeleton className="h-9 w-full" /> : (
            <Field
              label="Folder path on the server"
              hint={folder.data?.poll_interval_seconds ? `Checked every ${folder.data.poll_interval_seconds} seconds.` : 'An absolute path, e.g. /var/lib/scanner_intake'}
            >
              <Input value={path} onChange={(e) => setPath(e.target.value)} className="font-mono" required />
            </Field>
          )}
          <Button type="submit" variant="primary" className="self-start" loading={savingF} disabled={!path.trim() || path.trim() === folder.data?.path}>Save folder</Button>
        </form>
      </Card>

      <BedNumbers />

      <Dialog
        open={confirmLower}
        onOpenChange={setConfirmLower}
        title={`Lower the threshold to ${value}%?`}
        description={`Values read with ${value}–${current - 1}% confidence will go into patient records without a person checking them.`}
        footer={(
          <>
            <Button onClick={() => setConfirmLower(false)}>Keep {current}%</Button>
            <Button variant="primary" loading={savingT} onClick={saveThreshold}>Lower to {value}%</Button>
          </>
        )}
      />
    </div>
  );
}
