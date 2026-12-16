import PropTypes from 'prop-types';

/**
 * Who this record is about, in one line that stays put: name, then sex, age, date of birth
 * and MRN. Children (the allergy strip, tabs) sit directly underneath.
 */
export default function PatientHeader({ name, sex, age, dob, mrn, meta, actions, children }) {
  const facts = [sex, age != null ? `${age} y` : null, dob ? `Born ${dob}` : null].filter(Boolean);
  return (
    <header className="flex flex-col gap-3 border-b border-border bg-surface px-6 pt-4">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h1 className="truncate text-title-lg font-semibold">{name || 'Name not recorded'}</h1>
          <p className="text-body text-fg-secondary">
            {facts.join(' · ')}
            {mrn && <>{facts.length ? ' · ' : ''}<span className="font-mono text-label text-fg">{mrn}</span></>}
          </p>
        </div>
        {meta && <p className="ml-auto text-caption text-fg-tertiary">{meta}</p>}
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
      {children}
    </header>
  );
}

PatientHeader.propTypes = {
  name: PropTypes.string,
  sex: PropTypes.string,
  age: PropTypes.number,
  dob: PropTypes.string,
  mrn: PropTypes.string,
  meta: PropTypes.node,
  actions: PropTypes.node,
  children: PropTypes.node,
};
