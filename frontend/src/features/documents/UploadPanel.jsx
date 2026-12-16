import PropTypes from 'prop-types';
import { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { AlertCircle, FileText, UploadCloud, X } from 'lucide-react';
import { uploadDocuments } from '../../api';
import { Button, IconButton, Notice, cx } from '../../design-system';
import { ACCEPT_ATTRIBUTE, MAX_UPLOAD_MB, formatSize, problemWith } from './uploadRules';

let nextKey = 1;

const describeUploadError = (err) => {
  const status = err.response?.status;
  const detail = err.response?.data?.detail;
  if (status === 429) return 'Too many uploads in a minute. Wait a moment and upload again.';
  if (status === 413) return typeof detail === 'string' ? detail : `A file is larger than the ${MAX_UPLOAD_MB} MB limit.`;
  return typeof detail === 'string' ? detail : 'The upload did not reach the server. Check your connection and try again.';
};

/**
 * Add scanned or digital documents. Each file is checked as soon as it is added, so a wrong
 * file is explained before anything is sent; the server's own verdict is shown per file after.
 */
export default function UploadPanel({ onUploaded }) {
  const inputRef = useRef(null);
  const [staged, setStaged] = useState([]);
  const [dragging, setDragging] = useState(false);
  const [result, setResult] = useState(null);

  const add = (fileList) => {
    const files = [...(fileList || [])].map((file) => ({ key: nextKey++, file, problem: problemWith(file) }));
    if (files.length) {
      setStaged((s) => [...s, ...files]);
      setResult(null);
    }
  };
  const valid = staged.filter((s) => !s.problem);

  const upload = useMutation({
    mutationFn: () => uploadDocuments(valid.map((s) => s.file)),
    onSuccess: (data) => {
      setResult({ ok: true, accepted: data.accepted_count ?? data.accepted?.length ?? 0, rejected: data.rejected || [] });
      setStaged((s) => s.filter((x) => x.problem));
      onUploaded?.();
    },
    onError: (err) => setResult({ ok: false, message: describeUploadError(err) }),
  });

  return (
    <section aria-labelledby="upload-heading" className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
      <h2 id="upload-heading" className="text-body-lg font-semibold">Add documents</h2>
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); add(e.dataTransfer.files); }}
        className={cx(
          'flex flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed px-6 py-6 text-center transition-colors duration-fast',
          dragging ? 'border-accent bg-accent-subtle' : 'border-border-strong bg-canvas',
        )}
      >
        <UploadCloud size={24} className="text-fg-tertiary" aria-hidden="true" />
        <p className="text-body">
          Drop files here, or{' '}
          <button type="button" onClick={() => inputRef.current?.click()} className="font-semibold text-accent underline underline-offset-2">choose files</button>
        </p>
        <p className="text-caption text-fg-tertiary">PDF, PNG, JPG or TIFF, up to {MAX_UPLOAD_MB} MB each. Scans and handwriting are fine.</p>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT_ATTRIBUTE}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => { add(e.target.files); e.target.value = ''; }}
        />
      </div>

      {staged.length > 0 && (
        <ul aria-label="Files to upload" className="flex flex-col divide-y divide-border rounded-md border border-border">
          {staged.map(({ key, file, problem }) => (
            <li key={key} className="flex items-center gap-3 px-3 py-2">
              {problem ? <AlertCircle size={16} className="shrink-0 text-critical" aria-hidden="true" /> : <FileText size={16} className="shrink-0 text-fg-tertiary" aria-hidden="true" />}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-body">{file.name}</span>
                <span className={cx('text-caption', problem ? 'text-critical' : 'text-fg-tertiary')}>{problem || formatSize(file.size)}</span>
              </span>
              <IconButton size="sm" label={`Remove ${file.name}`} icon={<X size={14} />} onClick={() => setStaged((s) => s.filter((x) => x.key !== key))} />
            </li>
          ))}
        </ul>
      )}

      {result?.ok && (
        <Notice tone={result.rejected.length ? 'caution' : 'success'} title={`${result.accepted} document${result.accepted === 1 ? '' : 's'} uploaded`}>
          {result.accepted > 0 && <p>{result.accepted === 1 ? 'It is' : 'They are'} being processed in the list below.</p>}
          {result.rejected.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {result.rejected.map((r, i) => <li key={i}><strong className="font-semibold">{r.filename}</strong> was refused: {r.reason}</li>)}
            </ul>
          )}
        </Notice>
      )}
      {result && !result.ok && <Notice tone="critical" title="Nothing was uploaded">{result.message}</Notice>}

      {staged.length > 0 && (
        <div className="flex items-center justify-end gap-2">
          {staged.length !== valid.length && <span className="mr-auto text-label text-fg-secondary">Files with a problem will not be sent.</span>}
          <Button variant="ghost" onClick={() => setStaged([])}>Clear</Button>
          <Button variant="primary" loading={upload.isPending} disabled={!valid.length} onClick={() => upload.mutate()}>
            Upload {valid.length} file{valid.length === 1 ? '' : 's'}
          </Button>
        </div>
      )}
    </section>
  );
}

UploadPanel.propTypes = { onUploaded: PropTypes.func };
