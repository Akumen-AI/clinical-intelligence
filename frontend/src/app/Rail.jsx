import PropTypes from 'prop-types';
import { Link } from 'react-router-dom';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Tooltip, cx } from '../design-system';
import { ROLE_LABELS } from '../utils/rbac';

/** Left navigation. Collapsed it shows icons (named by tooltip and aria-label); open, labels too. */
export default function Rail({ items, activeId, open, onToggle, badges, user }) {
  return (
    <nav
      aria-label="Main"
      className={cx(
        'flex h-full shrink-0 flex-col border-r border-border bg-surface py-3 transition-[width] duration-base ease-out',
        open ? 'w-rail-open px-3' : 'w-rail items-center px-2',
      )}
    >
      <ul className="flex flex-1 flex-col gap-1">
        {items.map((item) => {
          const Icon = item.icon;
          const active = item.id === activeId;
          const badge = item.badge ? badges[item.badge] : null;
          const name = badge ? `${item.label}, ${badge} waiting` : item.label;
          const link = (
            <Link
              to={item.to}
              aria-current={active ? 'page' : undefined}
              aria-label={open ? undefined : name}
              className={cx(
                'relative flex h-9 items-center gap-2.5 rounded-md text-body no-underline transition-colors duration-fast',
                open ? 'px-2.5' : 'w-10 justify-center',
                active ? 'bg-accent-subtle font-semibold text-accent' : 'text-fg-secondary hover:bg-surface-sunken hover:text-fg',
              )}
            >
              <Icon size={18} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
              {open && <span className="flex-1 truncate">{item.label}</span>}
              {badge ? (
                <span
                  aria-hidden={!open || undefined}
                  className={cx(
                    'inline-flex items-center justify-center rounded-full bg-accent text-caption font-semibold text-accent-fg',
                    open ? 'h-[18px] min-w-[18px] px-1.5' : 'absolute -right-1 -top-1 h-4 min-w-4 px-1',
                  )}
                >
                  {badge}
                </span>
              ) : null}
            </Link>
          );
          return (
            <li key={item.id}>
              {open ? link : <Tooltip content={name} side="right">{link}</Tooltip>}
            </li>
          );
        })}
      </ul>
      {open && user && (
        <div className="mb-2 flex flex-col border-t border-border px-2.5 pt-3">
          <span className="truncate text-label font-medium text-fg">{user.email}</span>
          <span className="text-caption text-fg-tertiary">{ROLE_LABELS[user.role] || user.role}</span>
        </div>
      )}
      <Tooltip content={open ? undefined : 'Expand navigation'} side="right">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-label={open ? 'Collapse navigation' : 'Expand navigation'}
          className={cx(
            'flex h-9 items-center gap-2.5 rounded-md text-label text-fg-secondary hover:bg-surface-sunken hover:text-fg',
            open ? 'px-2.5' : 'w-10 justify-center',
          )}
        >
          {open ? <PanelLeftClose size={18} aria-hidden="true" /> : <PanelLeftOpen size={18} aria-hidden="true" />}
          {open && 'Collapse'}
        </button>
      </Tooltip>
    </nav>
  );
}

Rail.propTypes = {
  items: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
    icon: PropTypes.elementType.isRequired,
    to: PropTypes.string.isRequired,
    badge: PropTypes.string,
  })).isRequired,
  activeId: PropTypes.string,
  open: PropTypes.bool.isRequired,
  onToggle: PropTypes.func.isRequired,
  badges: PropTypes.objectOf(PropTypes.number).isRequired,
  user: PropTypes.shape({ email: PropTypes.string, role: PropTypes.string }),
};
