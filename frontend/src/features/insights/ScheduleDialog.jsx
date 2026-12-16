import PropTypes from 'prop-types';
import { useEffect, useState } from 'react';
import { Button, Dialog, Field, Input, Notice, Select } from '../../design-system';
import { FREQUENCIES, describeCron, filterChips } from './insightsData';

/** Save a report's filters to run on a schedule and arrive as a file. */
export default function ScheduleDialog({ open, onOpenChange, filters, defaultTitle, onSave, saving, error }) {
  const [title, setTitle] = useState(defaultTitle || '');
  const [frequency, setFrequency] = useState('weekly');
  const [cron, setCron] = useState('');
  const [format, setFormat] = useState('pdf');
  useEffect(() => { if (open) setTitle(defaultTitle || ''); }, [open, defaultTitle]);
  const schedule = frequency === 'custom' ? cron.trim() : FREQUENCIES.find(([id]) => id === frequency)[2];
  const chips = filterChips(filters);

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Save as a scheduled report"
      description="It runs with your access at the time, and the file appears under Schedules."
      size="lg"
      footer={(
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" type="submit" form="schedule-form" loading={saving} disabled={!title.trim() || !schedule}>Save schedule</Button>
        </>
      )}
    >
      <form id="schedule-form" className="flex flex-col gap-4 pb-2" onSubmit={(e) => { e.preventDefault(); onSave({ title: title.trim(), filters, schedule, output_format: format }); }}>
        {error && <Notice tone="critical">{error}</Notice>}
        <Field label="Name"><Input value={title} onChange={(e) => setTitle(e.target.value)} required autoFocus /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="How often">
            <Select value={frequency} onChange={(e) => setFrequency(e.target.value)}>
              {FREQUENCIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              <option value="custom">Custom (cron)</option>
            </Select>
          </Field>
          <Field label="File type">
            <Select value={format} onChange={(e) => setFormat(e.target.value)}>
              <option value="pdf">PDF</option>
              <option value="xlsx">Excel (.xlsx)</option>
              <option value="csv">CSV</option>
            </Select>
          </Field>
        </div>
        {frequency === 'custom' && (
          <Field label="Cron expression (UTC)" hint={cron.trim() ? describeCron(cron) : 'Five fields, e.g. 0 7 * * 1 for Mondays at 07:00. At most hourly.'}>
            <Input value={cron} onChange={(e) => setCron(e.target.value)} className="font-mono" />
          </Field>
        )}
        <div className="flex flex-col gap-1">
          <p className="text-label font-medium text-fg-secondary">Filters</p>
          <p className="text-body">
            {chips.length ? chips.map((c) => `${c.label}: ${c.value}`).join(' · ') : 'None: every record you can see'}
            {filters?.group_by ? ` · grouped by ${filters.group_by.replace('_', ' ')}` : ''}
          </p>
        </div>
      </form>
    </Dialog>
  );
}

ScheduleDialog.propTypes = {
  open: PropTypes.bool.isRequired,
  onOpenChange: PropTypes.func.isRequired,
  filters: PropTypes.object,
  defaultTitle: PropTypes.string,
  onSave: PropTypes.func.isRequired,
  saving: PropTypes.bool,
  error: PropTypes.node,
};
