import { describe, it, expect } from 'vitest';
import { STATUS_FILTERS, documentTypeLabel, isProcessing, stageOf } from '../pipeline';
import { formatSize, problemWith } from '../uploadRules';

describe('stageOf', () => {
  it('places in-flight statuses on their step, whatever their case', () => {
    expect(stageOf({ status: 'QUEUED' })).toMatchObject({ step: 0, finished: false, outcome: 'processing' });
    expect(stageOf({ status: 'PREPROCESSING' }).step).toBe(1);
    expect(stageOf({ status: 'classified' }).step).toBe(2);
    expect(isProcessing({ status: 'extracting' })).toBe(true);
  });

  it('says what a person has to do next', () => {
    expect(stageOf({ status: 'extracted', pending_fields: 3 })).toMatchObject({ outcome: 'verify', label: '3 to verify', action: 'verify' });
    expect(stageOf({ status: 'unlinked' })).toMatchObject({ outcome: 'patient', action: 'verify' });
    expect(stageOf({ status: 'failed' })).toMatchObject({ outcome: 'failed', action: 'retry', pathUnknown: true });
    expect(stageOf({ status: 'pending_review' })).toMatchObject({ outcome: 'manual', action: 'retry' });
  });

  it('says when nothing is needed', () => {
    expect(stageOf({ status: 'committed', pending_fields: 0 })).toMatchObject({ outcome: 'added', action: null });
    expect(stageOf({ status: 'extracted', pending_fields: 0 })).toMatchObject({ outcome: 'processed', action: null });
  });

  it('filters by what needs doing', () => {
    const attention = STATUS_FILTERS.find(([id]) => id === 'attention')[2];
    expect(attention(stageOf({ status: 'unlinked' }))).toBe(true);
    expect(attention(stageOf({ status: 'committed' }))).toBe(false);
  });

  it('labels document types in words', () => {
    expect(documentTypeLabel('DISCHARGE_SUMMARY')).toBe('Discharge summary');
    expect(documentTypeLabel(null)).toBeNull();
  });
});

describe('problemWith', () => {
  const file = (name, size = 1000) => ({ name, size });
  it('accepts the formats the server accepts', () => {
    for (const n of ['a.pdf', 'b.PNG', 'c.jpg', 'd.jpeg', 'e.tiff']) expect(problemWith(file(n))).toBeNull();
  });
  it('explains refusals in plain words', () => {
    expect(problemWith(file('notes.docx'))).toMatch(/\.docx files cannot be processed/);
    expect(problemWith(file('scan.tif'))).toMatch(/Rename \.tif/);
    expect(problemWith(file('big.pdf', 25 * 1024 * 1024))).toMatch(/20 MB limit/);
    expect(problemWith(file('empty.pdf', 0))).toBe('The file is empty.');
  });
  it('formats sizes', () => {
    expect(formatSize(2048)).toBe('2 KB');
    expect(formatSize(3.5 * 1024 * 1024)).toBe('3.5 MB');
  });
});
