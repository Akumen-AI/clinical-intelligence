import { createContext, useContext } from 'react';

export const ToastContext = createContext(null);

/**
 * toast({ title, description?, tone?: 'neutral'|'success'|'critical', action?: { label, onAction },
 *         duration?: ms }) → id. A toast with an action (e.g. Undo) stays 10 s by default.
 */
export const useToast = () => {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
};
