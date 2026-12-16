import PropTypes from 'prop-types';
import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cx } from '../cx';
import { Skeleton } from './Surface';

const compare = (a, b) => {
  if (a == null) return 1;
  if (b == null) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
};

/**
 * A table of records. Columns: { key, header, render?(row), sortValue?(row), sortable?, align?, className? }.
 * Sorting is client-side; pass `initialSort` as { key, dir }. Rows link out through a cell's
 * own <Link>, never a clickable <tr>, so keyboard users can reach them.
 */
export default function DataTable({
  columns, rows, rowKey, caption, density = 'compact', initialSort = null,
  loading = false, empty = null, stickyHeader = true, className,
}) {
  const [sort, setSort] = useState(initialSort);

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const col = columns.find((c) => c.key === sort.key);
    if (!col) return rows;
    const value = col.sortValue || ((row) => row[col.key]);
    const out = [...rows].sort((a, b) => compare(value(a), value(b)));
    return sort.dir === 'desc' ? out.reverse() : out;
  }, [rows, sort, columns]);

  const toggle = (key) => setSort((s) => (
    s?.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }
  ));

  const rowHeight = density === 'comfortable' ? 'h-11' : 'h-9';

  return (
    <div className={cx('overflow-x-auto', className)}>
      <table className="w-full border-collapse text-left text-body">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead className={cx(stickyHeader && 'sticky top-0 z-10')}>
          <tr className="bg-surface-sunken">
            {columns.map((col) => {
              const active = sort?.key === col.key;
              const ariaSort = active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : col.sortable ? 'none' : undefined;
              const SortIcon = active ? (sort.dir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
              return (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={ariaSort}
                  className={cx('h-9 border-b border-border px-3 text-label font-medium text-fg-secondary', col.align === 'right' && 'text-right', col.className)}
                >
                  {col.sortable ? (
                    <button
                      type="button"
                      onClick={() => toggle(col.key)}
                      className={cx('-mx-1 inline-flex items-center gap-1 rounded-sm px-1 hover:text-fg', col.align === 'right' && 'flex-row-reverse')}
                    >
                      {col.header}
                      <SortIcon size={12} aria-hidden="true" className={active ? 'text-fg' : 'text-fg-tertiary'} />
                    </button>
                  ) : col.header}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {loading && Array.from({ length: 4 }, (_, i) => (
            <tr key={`skeleton-${i}`} className={cx(rowHeight, 'border-b border-border')}>
              {columns.map((col) => (
                <td key={col.key} className="px-3"><Skeleton className="h-3 w-3/4" /></td>
              ))}
            </tr>
          ))}
          {!loading && sorted.map((row) => (
            <tr key={rowKey(row)} className={cx(rowHeight, 'border-b border-border bg-surface hover:bg-canvas')}>
              {columns.map((col) => (
                <td key={col.key} className={cx('px-3 align-middle', col.align === 'right' && 'text-right', col.className)}>
                  {col.render ? col.render(row) : row[col.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!loading && rows.length === 0 && empty}
    </div>
  );
}

DataTable.propTypes = {
  columns: PropTypes.arrayOf(PropTypes.shape({
    key: PropTypes.string.isRequired,
    header: PropTypes.node.isRequired,
    render: PropTypes.func,
    sortValue: PropTypes.func,
    sortable: PropTypes.bool,
    align: PropTypes.oneOf(['left', 'right']),
    className: PropTypes.string,
  })).isRequired,
  rows: PropTypes.array.isRequired,
  rowKey: PropTypes.func.isRequired,
  caption: PropTypes.string,
  density: PropTypes.oneOf(['compact', 'comfortable']),
  initialSort: PropTypes.shape({ key: PropTypes.string, dir: PropTypes.oneOf(['asc', 'desc']) }),
  loading: PropTypes.bool,
  empty: PropTypes.node,
  stickyHeader: PropTypes.bool,
  className: PropTypes.string,
};
