import '@testing-library/jest-dom/vitest';

// jsdom has no ResizeObserver; chart containers (recharts) need one to mount.
if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
