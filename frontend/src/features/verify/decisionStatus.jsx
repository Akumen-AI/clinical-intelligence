import { AlertCircle, Check, Pencil, X } from 'lucide-react';

/** How a decision shows on its row. */
export const decisionStatus = (decision) => {
  if (!decision) return null;
  if (decision.status === 'failed') return { tone: 'critical', icon: <AlertCircle size={12} aria-hidden="true" />, text: 'Not saved' };
  const saving = decision.status === 'pending' || decision.status === 'saving';
  if (decision.action === 'reject') {
    return { tone: 'critical', icon: <X size={12} aria-hidden="true" />, text: decision.reason ? `Rejected: ${decision.reason}` : 'Rejected', saving };
  }
  if (decision.correctedValue != null) return { tone: 'success', icon: <Pencil size={12} aria-hidden="true" />, text: 'Corrected', saving };
  return { tone: 'success', icon: <Check size={12} aria-hidden="true" />, text: 'Confirmed', saving };
};
