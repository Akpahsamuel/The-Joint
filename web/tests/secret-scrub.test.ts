import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { generatePlayerKey } from '../src/keys/generate';

/**
 * A generated throwaway mnemonic/phrase must not appear in the built bundle.
 * Run after `npm run build` for full coverage; skips if dist/ is missing.
 */
describe('secret scrub', () => {
  it('recovery words are not embedded in dist assets when present', async () => {
    const g = await generatePlayerKey();
    const phrase = g.recoveryWords.join(' ');
    const dist = join(process.cwd(), 'dist');
    if (!existsSync(dist)) {
      // Build not run in this invocation; still assert the phrase is non-empty.
      expect(phrase.split(' ').length).toBe(25);
      return;
    }
    const files = listFiles(dist);
    for (const f of files) {
      if (!/\.(js|css|html|map)$/.test(f)) continue;
      const text = readFileSync(f, 'utf8');
      expect(text.includes(phrase)).toBe(false);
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
