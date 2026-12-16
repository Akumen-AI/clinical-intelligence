import PropTypes from 'prop-types';
import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button, Checkbox, Dialog, Field, Input, Notice, Select } from '../../design-system';
import { ROLES, ROLE_LABELS } from '../../utils/rbac';

/** Department checkboxes from the known list; an admin can also type ones not seen yet. */
export function DepartmentPicker({ known, value, onChange }) {
  const [extra, setExtra] = useState('');
  const all = [...new Set([...known, ...value])].sort();
  const toggle = (d) => onChange(value.includes(d) ? value.filter((x) => x !== d) : [...value, d]);
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-label font-medium text-fg-secondary">Departments <span className="font-normal text-fg-tertiary">(optional)</span></legend>
      {all.length > 0 && (
        <div className="grid grid-cols-2 gap-1.5">
          {all.map((d) => <Checkbox key={d} label={d} checked={value.includes(d)} onChange={() => toggle(d)} />)}
        </div>
      )}
      <div className="flex items-end gap-2">
        <Field label="Add another department" optional className="flex-1">
          <Input value={extra} onChange={(e) => setExtra(e.target.value)} />
        </Field>
        <Button disabled={!extra.trim()} onClick={() => { onChange([...new Set([...value, extra.trim()])]); setExtra(''); }}>Add</Button>
      </div>
    </fieldset>
  );
}
DepartmentPicker.propTypes = { known: PropTypes.arrayOf(PropTypes.string).isRequired, value: PropTypes.arrayOf(PropTypes.string).isRequired, onChange: PropTypes.func.isRequired };

/** Create an account. The temporary password is shown once, by TemporaryPasswordDialog. */
export function AddUserDialog({ open, onOpenChange, departments, onCreate, saving, error }) {
  const [form, setForm] = useState({ email: '', role: 'nurse', department_access: [] });
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => { onOpenChange(o); if (!o) setForm({ email: '', role: 'nurse', department_access: [] }); }}
      title="Add a user"
      description="They get a temporary password and must choose their own when they first sign in."
      size="lg"
      footer={(
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" type="submit" form="add-user" loading={saving}>Create user</Button>
        </>
      )}
    >
      <form id="add-user" onSubmit={(e) => { e.preventDefault(); onCreate(form); }} className="flex flex-col gap-4 pb-2">
        {error && <Notice tone="critical">{error}</Notice>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Email"><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required autoFocus /></Field>
          <Field label="Role">
            <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </Select>
          </Field>
        </div>
        <DepartmentPicker known={departments} value={form.department_access} onChange={(v) => setForm({ ...form, department_access: v })} />
      </form>
    </Dialog>
  );
}
AddUserDialog.propTypes = {
  open: PropTypes.bool.isRequired, onOpenChange: PropTypes.func.isRequired, departments: PropTypes.array.isRequired,
  onCreate: PropTypes.func.isRequired, saving: PropTypes.bool, error: PropTypes.node,
};

/** A temporary password, shown once. It cannot be shown again; a new one can be issued. */
export function TemporaryPasswordDialog({ value, onDone }) {
  const [copied, setCopied] = useState(false);
  return (
    <Dialog
      open={Boolean(value)}
      onOpenChange={(o) => { if (!o) onDone(); }}
      dismissible={false}
      title={`Temporary password for ${value?.email || 'the user'}`}
      description="Give it to them in person or by phone, never by email. It is shown only now."
      footer={<Button variant="primary" onClick={onDone}>Done</Button>}
    >
      <div className="flex items-center gap-2 pb-2">
        <code data-testid="temp-password" className="flex-1 select-all rounded-sm border border-border-strong bg-surface-sunken px-3 py-2 font-mono text-body-lg">{value?.password}</code>
        <Button
          icon={copied ? <Check size={16} /> : <Copy size={16} />}
          onClick={() => navigator.clipboard?.writeText(value.password).then(() => setCopied(true)).catch(() => {})}
        >
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
    </Dialog>
  );
}
TemporaryPasswordDialog.propTypes = { value: PropTypes.shape({ email: PropTypes.string, password: PropTypes.string }), onDone: PropTypes.func.isRequired };
