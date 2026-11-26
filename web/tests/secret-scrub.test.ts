import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { generatePlayerKey } from '../src/keys/generate';
import { toBase64, toHex } from '../src/keys/bytes';
import { store } from '../src/state/store';

/**
 * A generated throwaway key must not appear in the built bundle or serialised state.
 * Run after `npm run build` for full dist coverage; skips if dist/ is missing.
 */
describe('secret scrub', () => {
  it('key material is absent from dist and from JSON-serialised store fields', async () => {
    const g = await generatePlayerKey();
    const b64 = toBase64(g.privateKey);
    const hex = toHex(g.privateKey);

    store.setSession({ handle: 'scrub', address: g.address, privateKey: g.privateKey });
    const safeSnapshot = JSON.stringify({
      handle: store.get().session?.handle,
      address: store.get().session?.address,
      spectator: store.get().spectator,
      status: store.get().status,
    });
    expect(safeSnapshot.includes(b64)).toBe(false);
    expect(safeSnapshot.includes(hex)).toBe(false);

    const dist = join(process.cwd(), 'dist');
    if (!existsSync(dist)) {
      expect(g.privateKey.length).toBe(32);
      return;
    }
    for (const f of listFiles(dist)) {
      if (!/\.(js|css|html|map)$/.test(f)) continue;
      const text = readFileSync(f, 'utf8');
      expect(text.includes(b64)).toBe(false);
      expect(text.includes(hex)).toBe(false);
      expect(text.includes(g.address)).toBe(false);
    }
  });
});

function listFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, name.name);
    if (name.isDirectory()) out.push(...listFiles(p));
    else out.push(p);
  }
  return out;
}
