import PropTypes from 'prop-types';
import { useState } from 'react';
import {
  Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { cx } from '../cx';
import DataTable from '../primitives/DataTable';
import { EmptyState } from '../primitives/Surface';

// Single-series charts: one data hue (--chart-1, validated against both surfaces), recessive
// grid and axes in text tokens, a tooltip that enhances and a table view that never gates.
const SERIES = 'rgb(var(--chart-1))';
const AXIS = { fill: 'rgb(var(--fg-tertiary))', fontSize: 12 };
const fmt = (v) => (typeof v === 'number' ? v.toLocaleString() : v);

function ChartTooltip({ active, payload, label, unit }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-border bg-surface px-3 py-2 shadow-overlay">
      <p className="text-body font-semibold text-fg">{fmt(payload[0].value)}{unit ? ` ${unit}` : ''}</p>
      <p className="text-caption text-fg-secondary">{label ?? payload[0].payload?.label}</p>
    </div>
  );
}
ChartTooltip.propTypes = { active: PropTypes.bool, payload: PropTypes.array, label: PropTypes.node, unit: PropTypes.string };

/**
 * A titled chart with a Chart / Table switch. The table carries every value, so nothing
 * depends on hovering. `data` rows are { label, count }.
 */
export function ChartFrame({ title, description, data, valueLabel = 'Count', labelHeader = 'Group', empty = 'No data for these filters.', children }) {
  const [view, setView] = useState('chart');
  return (
    <section aria-label={title} className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
      <div className="flex flex-wrap items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="text-body-lg font-semibold">{title}</h2>
          {description && <p className="text-label text-fg-secondary">{description}</p>}
        </div>
        {data.length > 0 && (
          <div role="group" aria-label={`${title}: view as`} className="flex rounded-md border border-border p-0.5">
            {['chart', 'table'].map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className={cx('h-7 rounded-sm px-2.5 text-label capitalize', view === v ? 'bg-surface-sunken font-semibold text-fg' : 'text-fg-secondary hover:text-fg')}
              >
                {v}
              </button>
            ))}
          </div>
        )}
      </div>
      {!data.length && <EmptyState title={empty} className="py-8" />}
      {data.length > 0 && view === 'chart' && children}
      {data.length > 0 && view === 'table' && (
        <DataTable
          caption={title}
          rowKey={(r) => String(r.label)}
          rows={data}
          stickyHeader={false}
          columns={[
            { key: 'label', header: labelHeader, sortable: true },
            { key: 'count', header: valueLabel, align: 'right', sortable: true, render: (r) => fmt(r.count) },
          ]}
        />
      )}
    </section>
  );
}
ChartFrame.propTypes = {
  title: PropTypes.string.isRequired,
  description: PropTypes.node,
  data: PropTypes.array.isRequired,
  valueLabel: PropTypes.string,
  labelHeader: PropTypes.string,
  empty: PropTypes.string,
  children: PropTypes.node,
};

/** Change over time: one 2px line; the latest point is labelled, the rest are on hover and in the table. */
export function TrendLine({ data, unit, height = 240, label }) {
  const last = data.length - 1;
  return (
    <div role="img" aria-label={label} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 20, right: 48, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="rgb(var(--border))" />
          <XAxis dataKey="label" tick={AXIS} axisLine={false} tickLine={false} minTickGap={24} />
          <YAxis tick={AXIS} axisLine={false} tickLine={false} width={40} allowDecimals={false} />
          <Tooltip content={<ChartTooltip unit={unit} />} cursor={{ stroke: 'rgb(var(--fg-tertiary))', strokeWidth: 1 }} />
          <Line
            type="linear"
            dataKey="count"
            stroke={SERIES}
            strokeWidth={2}
            isAnimationActive={false}
            dot={false}
            activeDot={{ r: 5, stroke: 'rgb(var(--surface))', strokeWidth: 2, fill: SERIES }}
          >
            <LabelList
              dataKey="count"
              content={({ x, y, value, index }) => (index === last
                ? <text x={x + 8} y={y + 4} textAnchor="start" fill="rgb(var(--fg))" fontSize={12} fontWeight={600}>{fmt(value)}</text>
                : null)}
            />
          </Line>
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
TrendLine.propTypes = { data: PropTypes.array.isRequired, unit: PropTypes.string, height: PropTypes.number, label: PropTypes.string.isRequired };

/**
 * Compare parts: horizontal bars, largest first, one hue, <=24px thick with a 4px rounded end.
 * Only the largest is labelled; every value is in the tooltip and the table. Longer lists
 * keep the top `max` and say how many more there are.
 */
export function RankedBars({ data, unit, max = 10, label }) {
  const ranked = [...data].sort((a, b) => b.count - a.count);
  const shown = ranked.slice(0, max);
  const rowH = 32;
  // Label column fits the longest label (about 7px a character at 12px), within 80-260px.
  const longest = Math.max(0, ...shown.map((d) => String(d.label ?? '').length));
  const labelWidth = Math.min(260, Math.max(80, Math.ceil(longest * 7) + 12));
  const maxChars = Math.floor((labelWidth - 12) / 7);
  return (
    <div className="flex flex-col gap-1">
      <div role="img" aria-label={label} style={{ height: shown.length * rowH + 16 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={shown} layout="vertical" margin={{ top: 0, right: 48, bottom: 0, left: 0 }} barCategoryGap={8}>
            <XAxis type="number" hide allowDecimals={false} />
            <YAxis
              type="category"
              dataKey="label"
              width={labelWidth}
              tick={{ ...AXIS, fill: 'rgb(var(--fg-secondary))' }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v) => (String(v).length > maxChars ? `${String(v).slice(0, maxChars - 1)}…` : v)}
            />
            <Tooltip content={<ChartTooltip unit={unit} />} cursor={{ fill: 'rgb(var(--surface-sunken))' }} />
            <Bar dataKey="count" fill={SERIES} barSize={20} radius={[0, 4, 4, 0]} isAnimationActive={false}>
              <LabelList
                dataKey="count"
                content={({ x, y, width, height: h, value, index }) => (index === 0
                  ? <text x={x + width + 6} y={y + h / 2} dominantBaseline="central" fill="rgb(var(--fg))" fontSize={12} fontWeight={600}>{fmt(value)}</text>
                  : null)}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      {ranked.length > max && <p className="text-caption text-fg-tertiary">Showing the top {max} of {ranked.length}. The table lists all.</p>}
    </div>
  );
}
RankedBars.propTypes = { data: PropTypes.array.isRequired, unit: PropTypes.string, max: PropTypes.number, label: PropTypes.string.isRequired };
