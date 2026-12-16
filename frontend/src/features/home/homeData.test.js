import { describe, it, expect } from 'vitest';
import { formatMetric, greeting, humanizeAction } from './homeData';

describe('homeData', () => {
  it('turns audit action codes into words, keeping acronyms', () => {
    expect(humanizeAction('hospital_dashboard_viewed')).toBe('Hospital dashboard viewed');
    expect(humanizeAction('rag_query')).toBe('RAG query');
    expect(humanizeAction('pdf_export.created')).toBe('PDF export created');
    expect(humanizeAction('')).toBe('');
  });

  it('greets by time of day', () => {
    expect(greeting(new Date(2026, 11, 14, 8))).toBe('Good morning');
    expect(greeting(new Date(2026, 11, 14, 14))).toBe('Good afternoon');
    expect(greeting(new Date(2026, 11, 14, 20))).toBe('Good evening');
  });

  it('formats metric values', () => {
    expect(formatMetric(36.36, '%')).toBe('36.4');
    expect(formatMetric(1284, 'visits')).toBe((1284).toLocaleString());
    expect(formatMetric(null, 'days')).toBe('—');
  });
});
