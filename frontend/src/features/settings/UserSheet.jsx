import PropTypes from 'prop-types';
import { useEffect, useMemo, useState } from 'react';
import { KeyRound, LockOpen, UserMinus } from 'lucide-react';
import { usePatients } from '../../api/queries';
import { Button, Checkbox, Dialog, Field, Input, Notice, Select, Sheet } from '../../design-system';
import { ROLES, ROLE_LABELS } from '../../utils/rbac';
import { parseServerDate } from '../../utils/time';
import { DepartmentPicker } from './UserDialogs';

const same = (a, b) => [...a].sort().join('|') === [...b].sort().join('|');

/**
 * Change one account: role, whether it is active, departments, patient access, password.
 * Changes that end the person's sessions are confirmed first and say so.
 */
export default function UserSheet({ user, open, onOpenChange, departments, actions, busy, error }) {
  const [form, setForm] = useState(null);
  const [confirm, setConfirm] = useState(null); // 'save' | 'reset'
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    if (user) setForm({ role: user.role, is_active: user.is_active, department_access: user.department_access || [] });
    setSearch('');
  }, [user]);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  const allPatients = usePatients('', { enabled: open });
  const found = usePatients(debounced, { enabled: open && debounced.length >= 2 });
  const names = useMemo(() => Object.fromEntries((allPatients.data || []).map((p) => [p.patient_id, p])), [allPatients.data]);
  if (!user || !form) return null;

  const granted = user.patient_access || [];
  const changed = form.role !== user.role || form.is_active !== user.is_active || !same(form.department_access, user.department_access || []);
  const endsSessions = form.role !== user.role || (user.is_active && !form.is_active);
  const locked = user.locked_until && parseServerDate(user.locked_until) > new Date();
  const save = () => actions.update(user, { role: form.role, is_active: form.is_active, department_access: form.department_access });

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={user.email} description={`${ROLE_LABELS[user.role] || user.role}${user.is_active ? '' : ' · disabled'}`} width={520}>
      <div className="flex flex-col gap-6">
        {error && <Notice tone="critical">{error}</Notice>}
        {locked && (
          <Notice tone="caution" title="Locked after repeated failed sign-ins" action={<Button size="sm" icon={<LockOpen size={14} />} loading={busy === 'unlock'} onClick={() => actions.unlock(user)}>Unlock</Button>}>
            They can try again once it is unlocked, or when the lock expires.
          </Notice>
        )}

        <section aria-labelledby="account-heading" className="flex flex-col gap-3">
          <h3 id="account-heading" className="text-body-lg font-semibold">Account</h3>
          <Field label="Role">
            <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </Select>
          </Field>
          <Checkbox
            label="Active"
            description="A disabled account cannot sign in. Its history is kept."
            checked={form.is_active}
            onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
          />
          <DepartmentPicker known={departments} value={form.department_access} onChange={(v) => setForm({ ...form, department_access: v })} />
          <div className="flex gap-2">
            <Button variant="primary" disabled={!changed} loading={busy === 'update'} onClick={() => (endsSessions ? setConfirm('save') : save())}>Save changes</Button>
            <Button variant="ghost" disabled={!changed} onClick={() => setForm({ role: user.role, is_active: user.is_active, department_access: user.department_access || [] })}>Undo changes</Button>
          </div>
        </section>

        <section aria-labelledby="patients-heading" className="flex flex-col gap-3">
          <h3 id="patients-heading" className="text-body-lg font-semibold">Patient access ({granted.length})</h3>
          <p className="text-label text-fg-secondary">Doctors and nurses see only the patients listed here (and unlinked documents, so they can file them).</p>
          {granted.length > 0 && (
            <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
              {granted.map((pid) => (
                <li key={pid} className="flex items-center gap-3 px-3 py-2">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate">{names[pid]?.name || 'Patient'}</span>
                    <span className="font-mono text-caption text-fg-tertiary">{names[pid]?.mrn || pid}</span>
                  </span>
                  <Button size="sm" variant="ghost" icon={<UserMinus size={14} />} loading={busy === `revoke:${pid}`} onClick={() => actions.revoke(user, pid)}>Remove</Button>
                </li>
              ))}
            </ul>
          )}
          <Field label="Give access to a patient" hint="Search by name or MRN.">
            <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
          </Field>
          {debounced.length >= 2 && (
            <ul aria-label="Matching patients" className="flex flex-col divide-y divide-border rounded-md border border-border">
              {(found.data || []).filter((p) => !granted.includes(p.patient_id)).slice(0, 8).map((p) => (
                <li key={p.patient_id} className="flex items-center gap-3 px-3 py-2">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate">{p.name}</span>
                    <span className="font-mono text-caption text-fg-tertiary">{p.mrn}</span>
                  </span>
                  <Button size="sm" loading={busy === `grant:${p.patient_id}`} onClick={() => actions.grant(user, p.patient_id)}>Grant</Button>
                </li>
              ))}
              {!found.isFetching && !(found.data || []).some((p) => !granted.includes(p.patient_id)) && (
                <li className="px-3 py-2 text-label text-fg-secondary">No other patients match.</li>
              )}
            </ul>
          )}
        </section>

        <section aria-labelledby="password-heading" className="flex flex-col gap-2">
          <h3 id="password-heading" className="text-body-lg font-semibold">Password</h3>
          <p className="text-label text-fg-secondary">Issue a new temporary password if they have forgotten theirs. It signs them out everywhere.</p>
          <Button className="self-start" icon={<KeyRound size={16} />} onClick={() => setConfirm('reset')}>Issue a temporary password</Button>
        </section>
      </div>

      <Dialog
        open={Boolean(confirm)}
        onOpenChange={(o) => { if (!o) setConfirm(null); }}
        title={confirm === 'reset' ? `Reset ${user.email}'s password?` : `Save changes to ${user.email}?`}
        description={confirm === 'reset'
          ? 'Their current password stops working and they are signed out everywhere. You will see a temporary password once.'
          : 'This signs them out everywhere. They will need to sign in again with the new access.'}
        footer={(
          <>
            <Button onClick={() => setConfirm(null)}>Cancel</Button>
            <Button
              variant="primary"
              loading={busy === 'reset' || busy === 'update'}
              onClick={() => { (confirm === 'reset' ? actions.reset(user) : save()); setConfirm(null); }}
            >
              {confirm === 'reset' ? 'Reset password' : 'Save and sign them out'}
            </Button>
          </>
        )}
      />
    </Sheet>
  );
}

UserSheet.propTypes = {
  user: PropTypes.object,
  open: PropTypes.bool.isRequired,
  onOpenChange: PropTypes.func.isRequired,
  departments: PropTypes.array.isRequired,
  actions: PropTypes.shape({
    update: PropTypes.func.isRequired, reset: PropTypes.func.isRequired, unlock: PropTypes.func.isRequired,
    grant: PropTypes.func.isRequired, revoke: PropTypes.func.isRequired,
  }).isRequired,
  busy: PropTypes.string,
  error: PropTypes.node,
};
