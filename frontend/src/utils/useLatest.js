import { useRef } from 'react';

/**
 * Ref that always holds the latest value. Lets an effect read current props/callbacks
 * without re-running whenever they change (e.g. "run only when the modal opens").
 */
export default function useLatest(value) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}
