import PropTypes from 'prop-types';
import { useEffect, useState } from 'react';
import { Command } from 'cmdk';
import { useNavigate } from 'react-router-dom';
import { BookOpen, CornerDownLeft, KeyRound, LogOut, Monitor, Moon, Sun, User } from 'lucide-react';
import { usePatients } from '../api/queries';
import { getPatientPath } from '../utils/rbac';
import { canOpenPath } from './routes';
import { useTheme } from './theme/useTheme';
import { Kbd, Spinner } from '../design-system';
import { POLICY_SHORTCUT } from './shortcuts';

const MIN_SEARCH = 2;

const Item = ({ onSelect, icon, children, hint, value }) => (
  <Command.Item
    value={value}
    onSelect={onSelect}
    className="flex h-9 cursor-pointer items-center gap-2.5 rounded-sm px-2.5 text-body text-fg data-[selected=true]:bg-surface-sunken"
  >
    <span className="text-fg-tertiary" aria-hidden="true">{icon}</span>
    <span className="flex-1 truncate">{children}</span>
    {hint && <span className="text-caption text-fg-tertiary">{hint}</span>}
  </Command.Item>
);

Item.propTypes = {
  onSelect: PropTypes.func.isRequired,
  icon: PropTypes.node,
  children: PropTypes.node.isRequired,
  hint: PropTypes.node,
  value: PropTypes.string,
};

/**
 * ⌘K: jump to a page, find a patient by name or MRN, or run an action.
 * Only what the signed-in role may open is listed.
 */
export default function CommandPalette({ open, onOpenChange, navItems, user, onSignOut, onAskPolicy }) {
  const navigate = useNavigate();
  const { setPreference } = useTheme();
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const canSearchPatients = canOpenPath(user?.role, '/patients');

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => { if (!open) setSearch(''); }, [open]);

  const patientQuery = usePatients(debounced, { enabled: open && canSearchPatients && debounced.length >= MIN_SEARCH });
  const patients = (patientQuery.data || []).slice(0, 8);

  const run = (fn) => () => { onOpenChange(false); fn(); };
  const pages = navItems.flatMap((item) => (item.sections.length > 1
    ? item.sections.map((s) => ({ key: s.to, label: `${item.label}: ${s.label}`, to: s.to, Icon: item.icon }))
    : [{ key: item.to, label: item.label, to: item.to, Icon: item.icon }]));

  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      label="Search patients, pages and actions"
      overlayClassName="fixed inset-0 z-40 bg-[rgb(16_24_32/0.32)] animate-fade-in"
      contentClassName="fixed left-1/2 top-[12vh] z-50 w-[min(600px,calc(100vw-32px))] -translate-x-1/2 animate-pop-in overflow-hidden rounded-lg border border-border bg-surface shadow-overlay"
    >
      <Command.Input
        value={search}
        onValueChange={setSearch}
        placeholder={canSearchPatients ? 'Search patients by name or MRN, pages and actions' : 'Search pages and actions'}
        className="h-12 w-full border-b border-border bg-transparent px-4 text-body-lg text-fg placeholder:text-fg-tertiary focus:outline-none"
      />
      <Command.List className="max-h-[60vh] overflow-y-auto p-2 [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-caption [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wide [&_[cmdk-group-heading]]:text-fg-tertiary">
        <Command.Empty className="px-3 py-6 text-center text-body text-fg-secondary">
          {patientQuery.isFetching || (canSearchPatients && search.trim().length >= MIN_SEARCH && search.trim() !== debounced) ? 'Searching…' : 'No matches.'}
        </Command.Empty>

        {canSearchPatients && debounced.length >= MIN_SEARCH && (
          <Command.Group heading="Patients">
            {patientQuery.isFetching && !patients.length && (
              <Command.Loading>
                <div className="flex items-center gap-2 px-2.5 py-2 text-label text-fg-secondary"><Spinner size={14} /> Searching patients…</div>
              </Command.Loading>
            )}
            {patients.map((p) => (
              <Item
                key={p.patient_id}
                value={`patient ${p.name} ${p.mrn || ''} ${p.patient_id}`}
                icon={<User size={16} />}
                hint={<span className="font-mono">{p.mrn}</span>}
                onSelect={run(() => navigate(getPatientPath(user?.role, p.patient_id)))}
              >
                {p.name || 'Unnamed patient'}
              </Item>
            ))}
          </Command.Group>
        )}

        <Command.Group heading="Go to">
          {pages.map(({ key, label, to, Icon }) => (
            <Item key={key} value={`page ${label}`} icon={<Icon size={16} />} hint={<CornerDownLeft size={12} />} onSelect={run(() => navigate(to))}>
              {label}
            </Item>
          ))}
        </Command.Group>

        <Command.Group heading="Actions">
          {onAskPolicy && (
            <Item value="ask a policy question" icon={<BookOpen size={16} />} hint={<Kbd>{POLICY_SHORTCUT}</Kbd>} onSelect={run(onAskPolicy)}>Ask a policy question</Item>
          )}
          <Item value="theme light" icon={<Sun size={16} />} onSelect={run(() => setPreference('light'))}>Use light theme</Item>
          <Item value="theme dark" icon={<Moon size={16} />} onSelect={run(() => setPreference('dark'))}>Use dark theme</Item>
          <Item value="theme system" icon={<Monitor size={16} />} onSelect={run(() => setPreference('system'))}>Match system theme</Item>
          <Item value="change password" icon={<KeyRound size={16} />} onSelect={run(() => navigate('/change-password'))}>Change password</Item>
          <Item value="sign out" icon={<LogOut size={16} />} onSelect={run(onSignOut)}>Sign out</Item>
        </Command.Group>
      </Command.List>
    </Command.Dialog>
  );
}

CommandPalette.propTypes = {
  open: PropTypes.bool.isRequired,
  onOpenChange: PropTypes.func.isRequired,
  navItems: PropTypes.array.isRequired,
  user: PropTypes.shape({ role: PropTypes.string }),
  onSignOut: PropTypes.func.isRequired,
  onAskPolicy: PropTypes.func,
};
