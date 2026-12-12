import { useCallback, useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { UserCog, RefreshCw, Plus, X, AlertCircle, Lock, KeyRound, Search } from 'lucide-react';
import {
  fetchUsers, createUser, updateUser, resetUserPassword, unlockUser,
  grantPatientAccess, revokePatientAccess, fetchPatients,
} from '../api';

const ROLES = ['doctor', 'nurse', 'hospital_admin', 'department_head', 'compliance', 'it'];

const inputStyle = {
  padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-light)',
  background: 'rgba(15, 23, 42, 0.5)', color: 'var(--text-main)', fontSize: '0.9rem',
};

const errorText = (err, fallback) => {
  const detail = err?.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) return detail.map((d) => d.msg).join('; ');
  return fallback;
};

const splitList = (text) => text.split(',').map((s) => s.trim()).filter(Boolean);

function TemporaryPassword({ value, onDone }) {
  return (
    <div className="alert-banner" role="status" style={{ marginBottom: '1rem', display: 'block' }}>
      <strong>Temporary password (shown once):</strong>{' '}
      <code data-testid="temp-password" style={{ userSelect: 'all' }}>{value}</code>
      <p style={{ fontSize: '0.85rem', marginTop: '0.35rem' }}>
        Give it to the user through a secure channel. They must change it at first login.
      </p>
      <button type="button" className="btn btn-secondary" onClick={onDone} style={{ marginTop: '0.5rem' }}>Done</button>
    </div>
  );
}
TemporaryPassword.propTypes = { value: PropTypes.string.isRequired, onDone: PropTypes.func.isRequired };

function UserDrawer({ user, onClose, onChanged, onPassword }) {
  const [departments, setDepartments] = useState((user.department_access || []).join(', '));
  const [patientQuery, setPatientQuery] = useState('');
  const [matches, setMatches] = useState([]);
  const [error, setError] = useState(null);

  const run = async (fn, fallback) => {
    setError(null);
    try {
      const result = await fn();
      if (result?.temporary_password) onPassword(result.temporary_password);
      onChanged(result?.user || result);
    } catch (err) {
      setError(errorText(err, fallback));
    }
  };

  const searchPatients = async () => {
    if (!patientQuery.trim()) return;
    try {
      setMatches((await fetchPatients(patientQuery.trim())).slice(0, 10));
    } catch (err) {
      setError(errorText(err, 'Patient search failed'));
    }
  };

  return (
    <aside className="glass-card" aria-label={`Edit ${user.email}`}
      style={{ position: 'fixed', top: 0, right: 0, height: '100vh', width: 420, overflowY: 'auto', padding: '1.5rem', zIndex: 50 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
        <h2 style={{ fontSize: '1.1rem', fontWeight: 600, color: 'var(--text-main)' }}>{user.email}</h2>
        <button type="button" onClick={onClose} className="btn btn-secondary" aria-label="Close"><X size={16} /></button>
      </div>
      {error && <div className="alert-banner error" role="alert" style={{ marginBottom: '1rem' }}><AlertCircle size={16} /> {error}</div>}

      <label style={{ display: 'block', marginBottom: '1rem' }}>
        <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Role</span>
        <select value={user.role} style={{ ...inputStyle, width: '100%' }}
          onChange={(e) => run(() => updateUser(user.id, { role: e.target.value }), 'Could not change role')}>
          {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
      </label>

      <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem', color: 'var(--text-main)' }}>
        <input type="checkbox" checked={user.is_active}
          onChange={(e) => run(() => updateUser(user.id, { is_active: e.target.checked }), 'Could not change status')} />
        Account active
      </label>

      <label style={{ display: 'block', marginBottom: '1rem' }}>
        <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Departments (comma-separated)</span>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <input value={departments} onChange={(e) => setDepartments(e.target.value)} style={{ ...inputStyle, flex: 1 }} />
          <button type="button" className="btn btn-secondary"
            onClick={() => run(() => updateUser(user.id, { department_access: splitList(departments) }), 'Could not save departments')}>
            Save
          </button>
        </div>
      </label>

      <h3 style={{ fontSize: '0.95rem', fontWeight: 600, margin: '1.25rem 0 0.5rem', color: 'var(--text-main)' }}>
        Patient access ({user.patient_access.length})
      </h3>
      <ul style={{ listStyle: 'none', padding: 0, marginBottom: '0.75rem' }}>
        {user.patient_access.map((pid) => (
          <li key={pid} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', padding: '0.25rem 0', color: 'var(--text-main)' }}>
            <code>{pid}</code>
            <button type="button" className="btn btn-secondary" style={{ padding: '0.1rem 0.5rem' }}
              onClick={() => run(() => revokePatientAccess(user.id, pid), 'Could not revoke access')}>Remove</button>
          </li>
        ))}
      </ul>
      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <input placeholder="Search patient name or MRN" value={patientQuery} style={{ ...inputStyle, flex: 1 }}
          onChange={(e) => setPatientQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && searchPatients()} />
        <button type="button" className="btn btn-secondary" onClick={searchPatients} aria-label="Search patients"><Search size={16} /></button>
      </div>
      <ul style={{ listStyle: 'none', padding: 0 }}>
        {matches.filter((p) => !user.patient_access.includes(p.patient_id)).map((p) => (
          <li key={p.patient_id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', padding: '0.25rem 0', color: 'var(--text-main)' }}>
            <span>{p.name} · {p.mrn}</span>
            <button type="button" className="btn btn-secondary" style={{ padding: '0.1rem 0.5rem' }}
              onClick={() => run(() => grantPatientAccess(user.id, p.patient_id), 'Could not grant access')}>Grant</button>
          </li>
        ))}
      </ul>

      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1.5rem', flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-secondary"
          onClick={() => run(() => resetUserPassword(user.id), 'Could not reset password')}>
          <KeyRound size={16} /> Reset password
        </button>
        {user.locked_until && (
          <button type="button" className="btn btn-secondary" onClick={() => run(() => unlockUser(user.id), 'Could not unlock')}>
            <Lock size={16} /> Unlock
          </button>
        )}
      </div>
    </aside>
  );
}
UserDrawer.propTypes = {
  user: PropTypes.object.isRequired,
  onClose: PropTypes.func.isRequired,
  onChanged: PropTypes.func.isRequired,
  onPassword: PropTypes.func.isRequired,
};

export default function AdminUsersPage() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [tempPassword, setTempPassword] = useState(null);
  const [newUser, setNewUser] = useState({ email: '', role: 'nurse', departments: '' });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setUsers(await fetchUsers({ search: search || null, role: roleFilter || null }));
    } catch (err) {
      setError(errorText(err, 'Failed to load users'));
    } finally {
      setLoading(false);
    }
  }, [search, roleFilter]);

  useEffect(() => { load(); }, [load]);

  const replaceUser = (updated) => {
    if (updated?.id) setUsers((list) => list.map((u) => (u.id === updated.id ? updated : u)));
  };

  const submitNewUser = async (e) => {
    e.preventDefault();
    setError(null);
    try {
      const result = await createUser({
        email: newUser.email, role: newUser.role, department_access: splitList(newUser.departments),
      });
      setTempPassword(result.temporary_password);
      setNewUser({ email: '', role: 'nurse', departments: '' });
      setUsers((list) => [result.user, ...list]);
    } catch (err) {
      setError(errorText(err, 'Could not create user'));
    }
  };

  const selected = users.find((u) => u.id === selectedId);

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="brand-wrapper">
          <div className="brand-logo"><UserCog size={26} color="#ffffff" /></div>
          <div className="brand-title">
            <h1>Users &amp; Access</h1>
            <p>Accounts, roles, departments and patient assignments</p>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '0.75rem' }}>
          <input placeholder="Search email" value={search} onChange={(e) => setSearch(e.target.value)} style={inputStyle} />
          <select aria-label="Filter by role" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} style={inputStyle}>
            <option value="">All roles</option>
            {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <button type="button" onClick={load} className="btn btn-secondary" disabled={loading}>
            <RefreshCw size={16} className={loading ? 'spin' : ''} /> Refresh
          </button>
        </div>
      </header>

      {error && <div className="alert-banner error" role="alert" style={{ marginBottom: '1rem' }}><AlertCircle size={16} /> {error}</div>}
      {tempPassword && <TemporaryPassword value={tempPassword} onDone={() => setTempPassword(null)} />}

      <form onSubmit={submitNewUser} className="glass-card" style={{ display: 'flex', gap: '0.75rem', padding: '1rem', marginBottom: '1.5rem', flexWrap: 'wrap' }}>
        <input type="email" required placeholder="new.user@hospital.org" aria-label="New user email" value={newUser.email}
          onChange={(e) => setNewUser({ ...newUser, email: e.target.value })} style={{ ...inputStyle, flex: 2 }} />
        <select aria-label="New user role" value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value })} style={inputStyle}>
          {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <input placeholder="Departments (optional)" aria-label="New user departments" value={newUser.departments}
          onChange={(e) => setNewUser({ ...newUser, departments: e.target.value })} style={{ ...inputStyle, flex: 1 }} />
        <button type="submit" className="btn btn-primary"><Plus size={16} /> Create user</button>
      </form>

      <div className="glass-card" style={{ overflowX: 'auto' }}>
        <table className="data-table" style={{ width: '100%' }}>
          <thead>
            <tr><th>Email</th><th>Role</th><th>Status</th><th>Patients</th><th>Departments</th><th /></tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.email}</td>
                <td>{u.role}</td>
                <td>
                  {!u.is_active ? 'Disabled' : u.locked_until ? 'Locked' : u.must_change_password ? 'Pending password change' : 'Active'}
                </td>
                <td>{u.patient_access.length}</td>
                <td>{(u.department_access || []).join(', ')}</td>
                <td><button type="button" className="btn btn-secondary" onClick={() => setSelectedId(u.id)}>Edit</button></td>
              </tr>
            ))}
            {!loading && users.length === 0 && (
              <tr><td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>No users match.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {selected && (
        <UserDrawer
          key={selected.id}
          user={selected}
          onClose={() => setSelectedId(null)}
          onChanged={replaceUser}
          onPassword={setTempPassword}
        />
      )}
    </div>
  );
}
