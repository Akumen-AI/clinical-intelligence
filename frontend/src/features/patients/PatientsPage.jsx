import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, Users } from 'lucide-react';
import { usePatients } from '../../api/queries';
import { Badge, Card, DataTable, EmptyState, Field, Input, Notice } from '../../design-system';
import { formatDate } from '../../utils/time';
import { ageFrom } from './patientData';

/** The patients the signed-in user may see, searchable by name or MRN. */
export default function PatientsPage() {
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);
  const patients = usePatients(debounced);
  const rows = patients.data || [];

  return (
    <div className="mx-auto flex w-full max-w-content flex-col gap-6 px-6 py-8 lg:px-8">
      <header className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-title-lg font-semibold">Patients</h1>
          <p className="text-body text-fg-secondary">Patients you have access to. Ask an administrator if someone is missing.</p>
        </div>
        <Field label="Find a patient" className="ml-auto w-full max-w-sm">
          <Input type="search" placeholder="Name or MRN" value={search} onChange={(e) => setSearch(e.target.value)} />
        </Field>
      </header>

      {patients.isError && <Notice tone="critical">The patient list could not be loaded.</Notice>}

      <Card flush>
        <DataTable
          caption="Patients"
          rowKey={(p) => p.patient_id}
          loading={patients.isLoading}
          rows={rows}
          initialSort={{ key: 'name', dir: 'asc' }}
          density="comfortable"
          columns={[
            {
              key: 'name', header: 'Name', sortable: true,
              render: (p) => (
                <span className="flex items-center gap-2">
                  <Link to={`/patients/${encodeURIComponent(p.patient_id)}`} className="font-medium text-accent">{p.name || 'Name not recorded'}</Link>
                  {p.duplicate_of && <Badge tone="caution">Possible duplicate</Badge>}
                </span>
              ),
            },
            { key: 'mrn', header: 'MRN', sortable: true, render: (p) => <span className="font-mono text-label">{p.mrn || '—'}</span> },
            { key: 'dob', header: 'Date of birth', sortable: true, render: (p) => (p.dob ? `${formatDate(p.dob) || p.dob}${ageFrom(p.dob) != null ? ` (${ageFrom(p.dob)} y)` : ''}` : '—') },
            { key: 'sex', header: 'Sex', render: (p) => p.sex || '—' },
          ]}
          empty={(
            <EmptyState icon={debounced ? <Search size={28} /> : <Users size={28} />} title={debounced ? `No patients match “${debounced}”` : 'No patients yet'}>
              {debounced ? 'Check the spelling, or search by MRN.' : 'Patients appear here once you have been given access to them.'}
            </EmptyState>
          )}
        />
      </Card>
      <p className="text-caption text-fg-tertiary">{!patients.isLoading && `${rows.length} patient${rows.length === 1 ? '' : 's'}`}</p>
    </div>
  );
}
