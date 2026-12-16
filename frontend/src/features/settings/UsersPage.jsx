import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { UserPlus, Users } from 'lucide-react';
import {
  createUser, grantPatientAccess, resetUserPassword, revokePatientAccess, unlockUser, updateUser,
} from '../../api';
import { useDashboardDepartments, useUsers } from '../../api/queries';
import {
  Badge, Button, Card, DataTable, EmptyState, Field, Input, Notice, Select, useToast,
} from '../../design-system';
import { ROLES, ROLE_LABELS } from '../../utils/rbac';
import { formatDate, parseServerDate } from '../../utils/time';
import { AddUserDialog, TemporaryPasswordDialog } from './UserDialogs';
import UserSheet from './UserSheet';

const detail = (err, fallback) => (typeof err?.response?.data?.detail === 'string' ? err.response.data.detail : fallback);

const statusBadges = (u) => {
  const out = [];
  if (!u.is_active) out.push(<Badge key="off">Disabled</Badge>);
  else out.push(<Badge key="on" tone="success">Active</Badge>);
  if (u.locked_until && parseServerDate(u.locked_until) > new Date()) out.push(<Badge key="lock" tone="critical">Locked</Badge>);
  if (u.must_change_password) out.push(<Badge key="pw" tone="caution">Pending password change</Badge>);
  return out;
};

/** Accounts, roles, departments and patient access. Every change is audited. */
export default function UsersPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [role, setRole] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);
  const users = useUsers(debounced, role);
  const departments = useDashboardDepartments().data?.departments || [];

  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [temp, setTemp] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [busy, setBusy] = useState(null);
  const [sheetError, setSheetError] = useState(null);
  const list = users.data || [];
  const open = list.find((u) => u.id === openId) || null;

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
  const run = async (key, fn, success) => {
    setBusy(key);
    setSheetError(null);
    try {
      const result = await fn();
      if (success) toast({ title: success, tone: 'success' });
      refresh();
      return result;
    } catch (err) {
      setSheetError(detail(err, 'The change was not saved.'));
      return null;
    } finally {
      setBusy(null);
    }
  };

  const actions = {
    update: (u, payload) => run('update', () => updateUser(u.id, payload), `${u.email} updated`),
    unlock: (u) => run('unlock', () => unlockUser(u.id), `${u.email} unlocked`),
    grant: (u, pid) => run(`grant:${pid}`, () => grantPatientAccess(u.id, pid), 'Access given'),
    revoke: (u, pid) => run(`revoke:${pid}`, () => revokePatientAccess(u.id, pid), 'Access removed'),
    reset: async (u) => {
      const res = await run('reset', () => resetUserPassword(u.id));
      if (res) setTemp({ email: u.email, password: res.temporary_password });
    },
  };

  const create = async (form) => {
    setSaving(true);
    setAddError(null);
    try {
      const res = await createUser({ email: form.email.trim(), role: form.role, department_access: form.department_access });
      setAdding(false);
      setTemp({ email: res.user.email, password: res.temporary_password });
      refresh();
    } catch (err) {
      setAddError(detail(err, 'The user could not be created.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-content flex-col gap-6 px-6 py-8 lg:px-8">
      <header className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-title-lg font-semibold">Users &amp; access</h1>
          <p className="text-body text-fg-secondary">Every change is recorded in the audit log. Disabling someone or changing their role signs them out everywhere.</p>
        </div>
        <Button className="ml-auto" variant="primary" icon={<UserPlus size={16} />} onClick={() => { setAddError(null); setAdding(true); }}>Add user</Button>
      </header>

      <div className="flex flex-wrap items-end gap-3">
        <Field label="Search" className="w-full max-w-xs"><Input type="search" placeholder="Email" value={search} onChange={(e) => setSearch(e.target.value)} /></Field>
        <Field label="Role" className="w-48">
          <Select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">All roles</option>
            {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
          </Select>
        </Field>
      </div>

      {users.isError && <Notice tone="critical">Users could not be loaded.</Notice>}

      <Card flush>
        <DataTable
          caption="Users"
          rowKey={(u) => u.id}
          loading={users.isLoading}
          rows={list}
          density="comfortable"
          initialSort={{ key: 'email', dir: 'asc' }}
          columns={[
            { key: 'email', header: 'Email', sortable: true, render: (u) => <button type="button" onClick={() => { setSheetError(null); setOpenId(u.id); }} className="text-left font-medium text-accent hover:underline">{u.email}</button> },
            { key: 'role', header: 'Role', sortable: true, render: (u) => ROLE_LABELS[u.role] || u.role },
            { key: 'status', header: 'Status', render: (u) => <span className="flex flex-wrap gap-1">{statusBadges(u)}</span> },
            { key: 'department_access', header: 'Departments', render: (u) => (u.department_access?.length ? u.department_access.join(', ') : <span className="text-fg-tertiary">None</span>) },
            { key: 'patients', header: 'Patients', align: 'right', sortValue: (u) => u.patient_access?.length || 0, sortable: true, render: (u) => u.patient_access?.length || 0 },
            { key: 'created_at', header: 'Added', sortable: true, render: (u) => formatDate(u.created_at) },
            { key: 'edit', header: <span className="sr-only">Edit</span>, align: 'right', render: (u) => <Button size="sm" variant="ghost" aria-label={`Edit ${u.email}`} onClick={() => { setSheetError(null); setOpenId(u.id); }}>Edit</Button> },
          ]}
          empty={<EmptyState icon={<Users size={28} />} title="No users match" />}
        />
      </Card>

      <AddUserDialog open={adding} onOpenChange={setAdding} departments={departments} onCreate={create} saving={saving} error={addError} />
      <TemporaryPasswordDialog value={temp} onDone={() => setTemp(null)} />
      <UserSheet
        user={open}
        open={Boolean(open)}
        onOpenChange={(o) => { if (!o) setOpenId(null); }}
        departments={departments}
        actions={actions}
        busy={busy}
        error={sheetError}
      />
    </div>
  );
}
