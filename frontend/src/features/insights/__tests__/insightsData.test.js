import { describe, it, expect } from 'vitest';
import { bucketVisits, describeCron, fillTimeSeries, filterChips, rangeFor } from '../insightsData';

describe('rangeFor', () => {
  it('counts the end day in the range', () => {
    expect(rangeFor('30d', new Date(2026, 11, 16))).toEqual({ start: '2026-11-17', end: '2026-12-16' });
  });
});

describe('bucketVisits', () => {
  it('counts visits per day and keeps empty days as zero', () => {
    const { period, data } = bucketVisits(
      [{ date: '2026-12-01', value: 1 }, { date: '2026-12-01', value: 1 }, { date: '2026-12-03', value: 1 }],
      '2026-12-01', '2026-12-03',
    );
    expect(period).toBe('day');
    expect(data.map((d) => d.count)).toEqual([2, 0, 1]);
  });

  it('switches to months for long ranges', () => {
    const { period, data } = bucketVisits([{ date: '2026-02-10', value: 1 }], '2026-01-01', '2026-04-30');
    expect(period).toBe('month');
    expect(data.map((d) => d.count)).toEqual([0, 1, 0, 0]);
  });
});

describe('filterChips', () => {
  it('lists set filters in words, in a stable order', () => {
    expect(filterChips({ date_to: '2026-06-30', diagnosis_contains: 'diabetes', department: '' })).toEqual([
      { key: 'diagnosis_contains', label: 'Diagnosis mentions', value: 'diabetes' },
      { key: 'date_to', label: 'To', value: '2026-06-30' },
    ]);
  });
});

describe('describeCron', () => {
  it('describes common schedules in words', () => {
    expect(describeCron('0 7 * * 1')).toBe('Every Monday at 07:00 UTC');
    expect(describeCron('30 6 * * *')).toBe('Every day at 06:30 UTC');
    expect(describeCron('0 7 1 * *')).toBe('On day 1 of each month at 07:00 UTC');
    expect(describeCron('*/15 * * * *')).toBe('Custom (*/15 * * * *)');
  });
});

describe('fillTimeSeries', () => {
  it('orders months, fills the gaps with zero and words the labels', () => {
    const out = fillTimeSeries([{ label: '2026-03', count: 4 }, { label: '2026-01', count: 2 }]);
    expect(out.map((r) => r.count)).toEqual([2, 0, 4]);
    expect(out).toHaveLength(3);
    expect(out[0].label).not.toBe('2026-01');
    expect(out[0].label).toMatch(/2026/);
  });

  it('fills missing days', () => {
    const out = fillTimeSeries([{ label: '2026-12-01', count: 1 }, { label: '2026-12-04', count: 3 }]);
    expect(out.map((r) => r.count)).toEqual([1, 0, 0, 3]);
  });

  it('crosses a year boundary', () => {
    const out = fillTimeSeries([{ label: '2025-11', count: 1 }, { label: '2026-02', count: 1 }]);
    expect(out.map((r) => r.count)).toEqual([1, 0, 0, 1]);
  });

  it('leaves non-date groups and over-long spans alone', () => {
    const groups = [{ label: 'Cardiology', count: 3 }];
    expect(fillTimeSeries(groups)).toBe(groups);
    const long = [{ label: '2020-01-01', count: 1 }, { label: '2026-01-01', count: 1 }];
    expect(fillTimeSeries(long)).toBe(long);
    expect(fillTimeSeries([])).toEqual([]);
  });
});
