import PropTypes from 'prop-types';
import { Link, useNavigate } from 'react-router-dom';
import { Check, KeyRound, LogOut, Monitor, Moon, Search, Sun } from 'lucide-react';
import { IconButton, Kbd, Menu } from '../design-system';
import { useTheme } from './theme/useTheme';
import { ROLE_LABELS } from '../utils/rbac';
import { SEARCH_SHORTCUT, SEARCH_SHORTCUT_ARIA } from './shortcuts';


const initials = (email = '') => email.split('@')[0].split(/[._-]+/).filter(Boolean).slice(0, 2)
  .map((part) => part[0].toUpperCase()).join('') || '?';

export default function TopBar({ title, user, onOpenSearch, onSignOut }) {
  const { preference, resolved, setPreference } = useTheme();
  const navigate = useNavigate();
  const ThemeIcon = preference === 'system' ? Monitor : resolved === 'dark' ? Moon : Sun;
  const mark = (value) => (preference === value ? <Check size={14} /> : <span className="inline-block w-3.5" />);

  return (
    <header className="flex h-topbar shrink-0 items-center gap-4 border-b border-border bg-surface px-4">
      <Link to="/home" className="text-body font-semibold tracking-tight text-fg no-underline">
        Clinical Intelligence
      </Link>
      {title && (
        <>
          <span aria-hidden="true" className="text-fg-tertiary">/</span>
          <span className="truncate text-body text-fg-secondary">{title}</span>
        </>
      )}

      <button
        type="button"
        onClick={onOpenSearch}
        aria-keyshortcuts={SEARCH_SHORTCUT_ARIA}
        className="ml-auto flex h-8 w-80 max-w-[40vw] items-center gap-2 rounded-md border border-border bg-canvas px-2.5 text-label text-fg-tertiary hover:border-border-strong"
      >
        <Search size={16} aria-hidden="true" />
        <span className="flex-1 truncate text-left">Search patients, pages and actions</span>
        <Kbd>{SEARCH_SHORTCUT}</Kbd>
      </button>

      <Menu
        label="Theme"
        trigger={<IconButton label="Theme" variant="outline" icon={<ThemeIcon size={16} aria-hidden="true" />} tooltip={false} />}
        items={[
          { label: 'Match system', icon: mark('system'), onSelect: () => setPreference('system') },
          { label: 'Light', icon: mark('light'), onSelect: () => setPreference('light') },
          { label: 'Dark', icon: mark('dark'), onSelect: () => setPreference('dark') },
        ]}
      />

      <Menu
        label="Account"
        trigger={(
          <button
            type="button"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-sunken text-caption font-semibold text-fg-secondary hover:text-fg"
          >
            {/* Initials are decoration; the name is the account itself (WCAG 2.5.3: no aria-label that hides visible text). */}
            <span aria-hidden="true">{initials(user?.email)}</span>
            <span className="sr-only">{`Account: ${user?.email || ''}, ${ROLE_LABELS[user?.role] || ''}`}</span>
          </button>
        )}
        items={[
          { label: 'Change password', icon: <KeyRound size={14} />, onSelect: () => navigate('/change-password') },
          { label: 'Sign out', icon: <LogOut size={14} />, onSelect: onSignOut, separatorBefore: true },
        ]}
      />
    </header>
  );
}

TopBar.propTypes = {
  title: PropTypes.string,
  user: PropTypes.shape({ email: PropTypes.string, role: PropTypes.string }),
  onOpenSearch: PropTypes.func.isRequired,
  onSignOut: PropTypes.func.isRequired,
};
