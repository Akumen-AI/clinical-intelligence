/**
 * A post-sign-in destination is only followed when it is a path inside this app.
 * Anything else ("//evil.example", "https://…", "/\\host") falls back to Home.
 */
export const safeNext = (value, fallback = '/home') => {
  if (typeof value !== 'string' || !value.startsWith('/')) return fallback;
  if (value.startsWith('//') || value.startsWith('/\\')) return fallback;
  if (value.startsWith('/login') || value.startsWith('/change-password')) return fallback;
  return value;
};
