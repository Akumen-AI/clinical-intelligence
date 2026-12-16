import PropTypes from 'prop-types';
import { useEffect, useMemo, useState } from 'react';
import { Check, Minus, UserPlus, X } from 'lucide-react';
import { createPatient, fetchNextMrn } from '../../api';
import { usePatients } from '../../api/queries';
import { Button, Field, Input, Notice, Select, Spinner, cx } from '../../design-system';
import { formatDate } from '../../utils/time';
import { identityMatch, parseIdentity } from './fields';

const normalizeSex = (s = '') => {
  const v = s.trim().toLowerCase();
  if (['f', 'female', 'woman'].includes(v)) return 'Female';
  if (['m', 'male', 'man'].includes(v)) return 'Male';
  return v ? 'Other' : '';
};

const MatchMark = ({ result }) => {
  if (result === true) return <span className="inline-flex items-center gap-1 text-success"><Check size={14} aria-hidden="true" />Matches</span>;
  if (result === false) return <span className="inline-flex items-center gap-1 text-critical"><X size={14} aria-hidden="true" />Different</span>;
  return <span className="inline-flex items-center gap-1 text-fg-tertiary"><Minus size={14} aria-hidden="true" />Compare by eye</span>;
};
MatchMark.propTypes = { result: PropTypes.bool };

const Row = ({ label, value, mono, result }) => (
  <div className="grid grid-cols-[92px_1fr_auto] items-baseline gap-2 text-body">
    <dt className="text-label text-fg-secondary">{label}</dt>
    <dd className={cx('min-w-0 truncate', mono && value && 'font-mono text-label')}>{value || <span className="text-fg-tertiary">Not given</span>}</dd>
    {result !== undefined && <dd className="text-label"><MatchMark result={result} /></dd>}
  </div>
);
Row.propTypes = { label: PropTypes.string, value: PropTypes.node, mono: PropTypes.bool, result: PropTypes.bool };

/**
 * Step 1 of verifying an unmatched document: who is it about? The identity written on the
 * document sits beside each candidate, part by part, so a wrong-patient link is hard to make.
 */
export default function PatientStep({ item, canDecide, onLink }) {
  const identity = useMemo(() => parseIdentity(item.extracted_value), [item.extracted_value]);
  const [search, setSearch] = useState(identity.name || identity.mrn || '');
  const [debounced, setDebounced] = useState(search);
  const [selected, setSelected] = useState(null);
  const [registering, setRegistering] = useState(false);
  const [form, setForm] = useState({ name: identity.name, dob: identity.dob, sex: normalizeSex(identity.sex), mrn: identity.mrn });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const byName = usePatients(debounced, { enabled: debounced.length >= 2 });
  const byMrn = usePatients(identity.mrn, { enabled: Boolean(identity.mrn) && identity.mrn !== debounced });
  const candidates = useMemo(() => {
    const seen = new Map();
    for (const p of [...(byMrn.data || []), ...(byName.data || [])]) if (!seen.has(p.patient_id)) seen.set(p.patient_id, p);
    return [...seen.values()]
      .map((p) => ({ patient: p, match: identityMatch(identity, p) }))
      .sort((a, b) => b.match.score - a.match.score)
      .slice(0, 6);
  }, [byName.data, byMrn.data, identity]);
  const searching = byName.isFetching || byMrn.isFetching;
  const chosen = candidates.find((c) => c.patient.patient_id === selected)?.patient;

  const openRegister = async () => {
    setRegistering(true);
    setError(null);
    if (!form.mrn) {
      try {
        const { next_mrn: nextMrn } = await fetchNextMrn();
        setForm((f) => ({ ...f, mrn: f.mrn || nextMrn }));
      } catch { /* the MRN can be typed by hand */ }
    }
  };

  const register = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const patient = await createPatient({ name: form.name.trim(), dob: form.dob.trim() || null, sex: form.sex || null, mrn: form.mrn.trim() || null });
      onLink({ patientId: patient.patient_id, name: patient.name || form.name });
    } catch (err) {
      const detail = err.response?.data?.detail;
      setError(typeof detail === 'string' ? detail : 'The patient could not be registered. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-title font-semibold">Who is this document about?</h2>
        <p className="text-body text-fg-secondary">
          No patient matched automatically. Confirm the patient before checking any other field.
        </p>
      </div>

      <section aria-labelledby="on-document" className="rounded-md border border-border bg-canvas p-3">
        <h3 id="on-document" className="mb-2 text-label font-semibold uppercase tracking-wide text-fg-tertiary">Written on the document</h3>
        <dl className="flex flex-col gap-1.5">
          <Row label="Name" value={identity.name} />
          <Row label="Date of birth" value={identity.dob} />
          <Row label="Sex" value={identity.sex} />
          <Row label="MRN" value={identity.mrn} mono />
        </dl>
      </section>

      {!canDecide && <Notice tone="info">View only. Nurses link documents to patients.</Notice>}

      {canDecide && !registering && (
        <>
          <Field label="Find the patient" hint="Search by name or MRN. Only patients you have access to are listed.">
            <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
          </Field>

          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">Candidate patients</legend>
            {searching && !candidates.length && (
              <p role="status" className="flex items-center gap-2 text-label text-fg-secondary"><Spinner size={14} /> Searching…</p>
            )}
            {!searching && debounced.length >= 2 && !candidates.length && (
              <p className="text-label text-fg-secondary">No patients found for “{debounced}”.</p>
            )}
            {candidates.map(({ patient: p, match }) => (
              <label
                key={p.patient_id}
                className={cx(
                  'flex cursor-pointer gap-3 rounded-md border p-3 transition-colors duration-fast',
                  selected === p.patient_id ? 'border-accent bg-accent-subtle' : 'border-border bg-surface hover:border-border-strong',
                )}
              >
                <input
                  type="radio"
                  name="candidate"
                  value={p.patient_id}
                  checked={selected === p.patient_id}
                  onChange={() => setSelected(p.patient_id)}
                  className="mt-1 h-4 w-4 accent-accent"
                />
                <dl className="flex min-w-0 flex-1 flex-col gap-1">
                  <Row label="Name" value={p.name} result={match.name} />
                  <Row label="Date of birth" value={formatDate(p.dob) || p.dob} result={match.dob} />
                  <Row label="MRN" value={p.mrn} mono result={match.mrn} />
                </dl>
              </label>
            ))}
          </fieldset>

          {chosen && (
            <Button variant="primary" onClick={() => onLink({ patientId: chosen.patient_id, name: chosen.name })}>
              Link to {chosen.name || 'this patient'}
            </Button>
          )}

          <div className="flex flex-col gap-2 border-t border-border pt-3">
            <p className="text-label text-fg-secondary">
              Not listed? If the patient already exists, ask an administrator for access rather than registering them again: a
              second record splits their history.
            </p>
            <Button className="self-start" icon={<UserPlus size={16} />} onClick={openRegister}>Register a new patient</Button>
          </div>
        </>
      )}

      {canDecide && registering && (
        <form onSubmit={register} className="flex flex-col gap-3" aria-label="Register a new patient">
          <h3 className="text-body-lg font-semibold">Register a new patient</h3>
          {error && <Notice tone="critical">{error}</Notice>}
          <Field label="Full name"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required autoFocus /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date of birth" hint="YYYY-MM-DD" optional><Input value={form.dob} onChange={(e) => setForm({ ...form, dob: e.target.value })} /></Field>
            <Field label="Sex" optional>
              <Select value={form.sex} onChange={(e) => setForm({ ...form, sex: e.target.value })}>
                <option value="">Not recorded</option>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Other">Other</option>
              </Select>
            </Field>
          </div>
          <Field label="MRN" optional><Input value={form.mrn} onChange={(e) => setForm({ ...form, mrn: e.target.value })} className="font-mono" /></Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRegistering(false)}>Cancel</Button>
            <Button type="submit" variant="primary" loading={saving}>Register and link</Button>
          </div>
        </form>
      )}
    </div>
  );
}

PatientStep.propTypes = {
  item: PropTypes.shape({ id: PropTypes.string, extracted_value: PropTypes.any }).isRequired,
  canDecide: PropTypes.bool.isRequired,
  onLink: PropTypes.func.isRequired,
};
