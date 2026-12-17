// Sign out after this much inactivity (shared workstations on wards), with a warning first.
export const IDLE_TIMEOUT_MS = Number(import.meta.env.VITE_IDLE_TIMEOUT_MINUTES || 30) * 60 * 1000;
export const IDLE_WARNING_MS = Math.min(60 * 1000, IDLE_TIMEOUT_MS / 2);
