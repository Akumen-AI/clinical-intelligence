import { parseServerDate } from '../../utils/time';

const CLAIM_TTL_MS = 15 * 60 * 1000; // matches the server's claim lifetime

/**
 * Group pending review items (one per field) into documents and summarise the queue.
 * Returns { documents: [...], total, needsPatient, oldestWaitMs, mine }.
 */
export const summarizeQueue = (items = [], userId = null, now = Date.now()) => {
  const byDoc = new Map();
  for (const item of items) {
    const doc = byDoc.get(item.document_id) || {
      documentId: item.document_id,
      filename: item.document_filename || null,
      fields: 0,
      needsPatient: false,
      createdAt: null,
      claimedBy: null,
      minConfidence: 1,
    };
    doc.fields += 1;
    if (typeof item.confidence_score === 'number') doc.minConfidence = Math.min(doc.minConfidence, item.confidence_score);
    if (item.field_name === 'patient_assignment') doc.needsPatient = true;
    const created = parseServerDate(item.created_at);
    if (created && (!doc.createdAt || created < doc.createdAt)) doc.createdAt = created;
    const claimedAt = parseServerDate(item.claimed_at);
    if (item.claimed_by && claimedAt && now - claimedAt.getTime() < CLAIM_TTL_MS) doc.claimedBy = item.claimed_by;
    byDoc.set(item.document_id, doc);
  }
  const documents = [...byDoc.values()].sort((a, b) => (
    (b.needsPatient - a.needsPatient) || ((a.createdAt?.getTime() ?? now) - (b.createdAt?.getTime() ?? now))
  ));
  const oldest = documents.reduce((min, d) => (d.createdAt && d.createdAt.getTime() < min ? d.createdAt.getTime() : min), Infinity);
  return {
    documents,
    total: documents.length,
    needsPatient: documents.filter((d) => d.needsPatient).length,
    oldestWaitMs: Number.isFinite(oldest) ? now - oldest : null,
    mine: userId ? documents.filter((d) => d.claimedBy === userId).length : 0,
  };
};
