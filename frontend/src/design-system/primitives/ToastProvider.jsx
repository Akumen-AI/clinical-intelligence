import PropTypes from 'prop-types';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import { ToastContext } from './useToast';
import { cx } from '../cx';

const DEFAULT_MS = 6000;
const WITH_ACTION_MS = 10000;
let nextId = 1;

function ToastItem({ toast, onDismiss }) {
  const timer = useRef(null);
  const start = useCallback(() => {
    timer.current = setTimeout(() => onDismiss(toast.id), toast.duration);
  }, [onDismiss, toast.id, toast.duration]);
  const pause = () => clearTimeout(timer.current);

  useEffect(() => {
    start();
    return () => clearTimeout(timer.current);
  }, [start]);

  const Icon = toast.tone === 'critical' ? AlertCircle : toast.tone === 'success' ? CheckCircle2 : null;
  return (
    <li
      onMouseEnter={pause}
      onMouseLeave={start}
      onFocus={pause}
      onBlur={start}
      className="pointer-events-auto flex w-[min(420px,calc(100vw-32px))] animate-pop-in items-start gap-3 rounded-lg bg-fg py-2.5 pl-3.5 pr-2 text-body text-canvas shadow-overlay"
    >
      {Icon && <Icon size={16} className={cx('mt-0.5 shrink-0', toast.tone === 'critical' ? 'text-critical-subtle' : 'text-success-subtle')} aria-hidden="true" />}
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="font-medium">{toast.title}</p>
        {toast.description && <p className="text-label opacity-80">{toast.description}</p>}
      </div>
      {toast.action && (
        <button
          type="button"
          onClick={() => { toast.action.onAction(); onDismiss(toast.id); }}
          className="h-7 shrink-0 rounded-md px-2 font-semibold underline underline-offset-2 hover:bg-canvas/10"
        >
          {toast.action.label}
        </button>
      )}
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={() => onDismiss(toast.id)}
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md opacity-80 hover:bg-canvas/10 hover:opacity-100"
      >
        <X size={14} aria-hidden="true" />
      </button>
    </li>
  );
}

ToastItem.propTypes = {
  toast: PropTypes.shape({
    id: PropTypes.number.isRequired,
    title: PropTypes.node.isRequired,
    description: PropTypes.node,
    tone: PropTypes.string,
    duration: PropTypes.number.isRequired,
    action: PropTypes.shape({ label: PropTypes.string, onAction: PropTypes.func }),
  }).isRequired,
  onDismiss: PropTypes.func.isRequired,
};

/**
 * Hosts toasts at the bottom centre. Two live regions: polite for confirmations,
 * assertive for errors, so screen readers announce each one once.
 */
export default function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => setToasts((list) => list.filter((t) => t.id !== id)), []);
  const toast = useCallback((options) => {
    const id = nextId++;
    const duration = options.duration ?? (options.action ? WITH_ACTION_MS : DEFAULT_MS);
    setToasts((list) => [...list.slice(-2), { tone: 'neutral', ...options, id, duration }]);
    return id;
  }, []);

  const value = useMemo(() => ({ toast, dismiss }), [toast, dismiss]);
  const region = (tone, live) => (
    <ol aria-live={live} aria-relevant="additions" className="flex flex-col items-center gap-2">
      {toasts.filter((t) => (tone === 'critical') === (t.tone === 'critical')).map((t) => (
        <ToastItem key={t.id} toast={t} onDismiss={dismiss} />
      ))}
    </ol>
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <section aria-label="Notifications" className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2">
        {region('critical', 'assertive')}
        {region('other', 'polite')}
      </section>
    </ToastContext.Provider>
  );
}

ToastProvider.propTypes = { children: PropTypes.node };
