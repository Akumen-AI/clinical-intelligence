// The nginx Content-Security-Policy allows index.html's inline theme script by its hash.
// If the script changes, the hash in nginx.conf must change with it, or the page loses
// its theme before first paint (and the browser logs a CSP violation).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

describe('Content-Security-Policy', () => {
  it('allows exactly the inline scripts in index.html', () => {
    const scripts = [...read('../../index.html').matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    const hashes = scripts.map((s) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`);
    const csp = read('../../nginx.conf').match(/Content-Security-Policy "([^"]+)"/)[1];
    const allowed = csp.match(/script-src ([^;]+)/)[1].split(/\s+/).filter((v) => v.startsWith("'sha256-"));
    expect(allowed.sort()).toEqual(hashes.sort());
    expect(csp).toMatch(/object-src 'none'/);
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
  });
});
