import PropTypes from 'prop-types';
import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button, Field, IconButton, Input, Textarea } from '../../design-system';
import { parseValue, serializeValue } from './fields';

const emptyRow = (meta) => Object.fromEntries(meta.keys.map(([k]) => [k, '']));

/**
 * Correct a field with a form shaped like the data (one row per medication, a box per vital
 * sign), never raw JSON. Saving confirms the corrected value. Escape cancels.
 */
export default function FieldEditor({ meta, raw, onSave, onCancel }) {
  const [state, setState] = useState(() => parseValue(raw, meta));
  const original = serializeValue(parseValue(raw, meta));
  const { kind, value } = state;
  const set = (next) => setState({ kind, value: next });

  const submit = (e) => {
    e.preventDefault();
    const out = serializeValue(state);
    onSave(out === original ? null : out);
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onCancel();
    }
  };

  const item = meta.item || 'item';

  return (
    <form onSubmit={submit} onKeyDown={onKeyDown} aria-label={`Correct ${meta.label}`} className="flex flex-col gap-3">
      {kind === 'text' && (
        <Field label={meta.label} hint={meta.kind !== 'text' ? 'This value could not be read as a form, so it is shown as text.' : undefined}>
          {String(value).length > 60
            ? <Textarea rows={3} value={value} onChange={(e) => set(e.target.value)} autoFocus />
            : <Input value={value} onChange={(e) => set(e.target.value)} autoFocus />}
        </Field>
      )}

      {kind === 'object' && (
        <div className="grid grid-cols-2 gap-x-3 gap-y-2">
          {meta.keys.map(([k, label], i) => (
            <Field key={k} label={label} optional>
              <Input value={value[k] ?? ''} onChange={(e) => set({ ...value, [k]: e.target.value })} autoFocus={i === 0} />
            </Field>
          ))}
        </div>
      )}

      {kind === 'list' && (
        <div className="flex flex-col gap-3">
          {value.map((row, r) => (
            <fieldset key={r} className="relative rounded-md border border-border p-3 pt-2">
              <legend className="flex items-center gap-2 px-1 text-label font-semibold text-fg">
                {item[0].toUpperCase() + item.slice(1)} {r + 1}
              </legend>
              <div className="absolute right-1.5 top-1.5">
                <IconButton
                  size="sm"
                  label={`Remove ${item} ${r + 1}`}
                  icon={<X size={14} />}
                  onClick={() => set(value.filter((_, i) => i !== r))}
                />
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                {meta.keys.map(([k, label], i) => (
                  <Field key={k} label={label} optional={i > 0}>
                    <Input
                      value={row[k] ?? ''}
                      onChange={(e) => set(value.map((x, j) => (j === r ? { ...x, [k]: e.target.value } : x)))}
                      autoFocus={r === 0 && i === 0}
                    />
                  </Field>
                ))}
              </div>
            </fieldset>
          ))}
          {!value.length && <p className="text-label text-fg-secondary">No {item}s. Add one if the document lists any.</p>}
          <Button size="sm" className="self-start" icon={<Plus size={14} />} onClick={() => set([...value, emptyRow(meta)])}>
            Add {item}
          </Button>
        </div>
      )}

      {kind === 'strings' && (
        <div className="flex flex-col gap-2">
          {value.map((s, r) => (
            <div key={r} className="flex items-end gap-2">
              <Field label={`${item[0].toUpperCase() + item.slice(1)} ${r + 1}`} className="flex-1">
                <Input value={s} onChange={(e) => set(value.map((x, j) => (j === r ? e.target.value : x)))} autoFocus={r === 0} />
              </Field>
              <IconButton label={`Remove ${item} ${r + 1}`} icon={<X size={14} />} onClick={() => set(value.filter((_, i) => i !== r))} />
            </div>
          ))}
          <Button size="sm" className="self-start" icon={<Plus size={14} />} onClick={() => set([...value, ''])}>Add {item}</Button>
        </div>
      )}

      <div className="flex justify-end gap-2 pt-1">
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button type="submit" variant="primary">Save and confirm</Button>
      </div>
    </form>
  );
}

FieldEditor.propTypes = {
  meta: PropTypes.shape({
    label: PropTypes.string.isRequired,
    kind: PropTypes.string.isRequired,
    item: PropTypes.string,
    keys: PropTypes.array,
  }).isRequired,
  raw: PropTypes.any,
  onSave: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
};
