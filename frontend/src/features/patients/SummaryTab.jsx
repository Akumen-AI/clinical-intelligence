import PropTypes from 'prop-types';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, FileText, FlaskConical, Pill, Stethoscope } from 'lucide-react';
import { Badge, Card, EmptyState, ProvenanceChip, Sparkline } from '../../design-system';
import { formatDate } from '../../utils/time';
import { labSeries, meaningfulFlag, splitMedications } from './patientData';

const Row = ({ children }) => <li className="flex items-start gap-3 border-t border-border py-2.5 first:border-t-0 first:pt-0">{children}</li>;
Row.propTypes = { children: PropTypes.node };

const source = (onSource, fieldId, title) => (fieldId
  ? <ProvenanceChip description={title} onClick={() => onSource({ fieldId, title })} />
  : <span className="text-caption text-fg-tertiary">No source recorded</span>);

function Medications({ meds, onSource }) {
  const { active, stopped } = splitMedications(meds);
  return (
    <Card title="Active medications">
      {!active.length && <EmptyState icon={<Pill size={24} />} title="No active medications recorded" />}
      <ul>
        {active.map((m) => (
          <Row key={m.id}>
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">{m.raw_text}</span>
              <span className="text-caption text-fg-tertiary">
                {[m.rxnorm_code && <span key="r" className="font-mono">RxNorm {m.rxnorm_code}</span>, m.started_date && `Started ${formatDate(m.started_date) || m.started_date}`]
                  .filter(Boolean).reduce((acc, x, i) => (i ? [...acc, ' · ', x] : [x]), [])}
              </span>
            </div>
            {source(onSource, m.source_field_id, `Source of ${m.raw_text}`)}
          </Row>
        ))}
      </ul>
      {stopped.length > 0 && (
        <details className="mt-3 border-t border-border pt-3">
          <summary className="cursor-pointer text-label font-medium text-fg-secondary">Stopped ({stopped.length})</summary>
          <ul className="mt-2">
            {stopped.map((m) => (
              <Row key={m.id}>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="text-fg-secondary line-through decoration-fg-tertiary">{m.raw_text}</span>
                  <span className="text-caption text-fg-tertiary">
                    {[m.discontinued_date && `Stopped ${formatDate(m.discontinued_date) || m.discontinued_date}`, m.discontinued_reason].filter(Boolean).join(': ') || 'Stopped'}
                  </span>
                </div>
                {source(onSource, m.source_field_id, `Source of ${m.raw_text}`)}
              </Row>
            ))}
          </ul>
        </details>
      )}
    </Card>
  );
}
Medications.propTypes = { meds: PropTypes.array.isRequired, onSource: PropTypes.func.isRequired };

function Labs({ results, onSource }) {
  const series = labSeries(results);
  return (
    <Card title="Lab results">
      {!series.length && <EmptyState icon={<FlaskConical size={24} />} title="No lab results recorded" />}
      <ul>
        {series.map((s) => {
          const flag = meaningfulFlag(s.latest.flag);
          const first = s.points[0].date;
          return (
            <Row key={s.name}>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-medium">{s.name}</span>
                  {s.loinc && <span className="font-mono text-caption text-fg-tertiary">LOINC {s.loinc}</span>}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-title font-semibold">{s.latest.text}</span>
                  {s.latest.unit && <span className="text-body text-fg-secondary">{s.latest.unit}</span>}
                  {flag && (
                    <Badge tone="caution" icon={flag === 'High' ? <ArrowUp size={12} aria-hidden="true" /> : flag === 'Low' ? <ArrowDown size={12} aria-hidden="true" /> : null}>
                      {flag}
                    </Badge>
                  )}
                  {s.numeric && (
                    <Sparkline
                      values={s.points.map((p) => p.value).filter((v) => v != null)}
                      label={`${s.name} over time: ${s.points.filter((p) => p.value != null).map((p) => p.value).join(', ')}`}
                      highlight={Boolean(flag)}
                    />
                  )}
                </div>
                <span className="text-caption text-fg-tertiary">
                  {s.points.length > 1 ? `${s.points.length} results${first ? ` since ${formatDate(first)}` : ''}` : s.latest.date ? formatDate(s.latest.date) : 'Date not recorded'}
                </span>
              </div>
              {source(onSource, s.latest.sourceFieldId, `Source of the latest ${s.name}`)}
            </Row>
          );
        })}
      </ul>
    </Card>
  );
}
Labs.propTypes = { results: PropTypes.array.isRequired, onSource: PropTypes.func.isRequired };

function Diagnoses({ diagnoses, onSource }) {
  return (
    <Card title="Diagnoses recorded in documents">
      <p className="mb-3 text-caption text-fg-tertiary">As written by clinicians in the source documents. This system does not make diagnoses.</p>
      {!diagnoses.length && <EmptyState icon={<Stethoscope size={24} />} title="None recorded" />}
      <ul>
        {diagnoses.map((d) => (
          <Row key={d.id}>
            <div className="flex min-w-0 flex-1 flex-col">
              <span>{d.raw_text}</span>
              {(d.icd10_code || d.snomed_code) && (
                <span className="font-mono text-caption text-fg-tertiary">
                  {[d.icd10_code && `ICD-10 ${d.icd10_code}`, d.snomed_code && `SNOMED ${d.snomed_code}`].filter(Boolean).join(' · ')}
                </span>
              )}
            </div>
            {source(onSource, d.source_field_id, `Source of ${d.raw_text}`)}
          </Row>
        ))}
      </ul>
    </Card>
  );
}
Diagnoses.propTypes = { diagnoses: PropTypes.array.isRequired, onSource: PropTypes.func.isRequired };

/** What a clinician needs first: medications, results, recorded diagnoses, recent documents. */
export default function SummaryTab({ records, onSource, documentsHref }) {
  const recent = [...(records.documents || [])].sort((a, b) => String(b.uploaded_at).localeCompare(String(a.uploaded_at))).slice(0, 5);
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
      <Medications meds={records.medications || []} onSource={onSource} />
      <Labs results={records.lab_results || []} onSource={onSource} />
      <Diagnoses diagnoses={records.diagnoses || []} onSource={onSource} />
      <Card title="Recent documents" actions={recent.length ? <Link to={documentsHref} className="text-label font-medium text-accent">All documents</Link> : null}>
        {!recent.length && <EmptyState icon={<FileText size={24} />} title="No documents yet" />}
        <ul>
          {recent.map((d) => (
            <Row key={d.document_id}>
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">{d.filename}</span>
                <span className="text-caption text-fg-tertiary">{[d.document_type, formatDate(d.uploaded_at)].filter(Boolean).join(' · ')}</span>
              </div>
              <ProvenanceChip label="View" description={`View ${d.filename}`} onClick={() => onSource({ documentId: d.document_id, title: d.filename })} />
            </Row>
          ))}
        </ul>
      </Card>
    </div>
  );
}

SummaryTab.propTypes = {
  records: PropTypes.shape({
    medications: PropTypes.array, lab_results: PropTypes.array, diagnoses: PropTypes.array, documents: PropTypes.array,
  }).isRequired,
  onSource: PropTypes.func.isRequired,
  documentsHref: PropTypes.string.isRequired,
};
