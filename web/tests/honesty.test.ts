import { describe, expect, it } from 'vitest';
import { copy } from '../src/copy/strings';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const FORBIDDEN_OUTSIDE_EXPORT = /\b(wallet|seed|phrase)\b/i;
const EXPORT_KEYS = new Set(['exportAccount', 'exportWarning', 'exportShow', 'exportHide']);

describe('U4 honesty copy', () => {
  it('landing honesty line names custody, testnet, and no income', () => {
    expect(copy.honesty).toMatch(/Testnet/);
    expect(copy.honesty).toMatch(/held by Tavern Town's server/);
    expect(copy.honesty).toMatch(/no cash value/i);
    expect(copy.honesty).toMatch(/Income is not promised/);
  });

  it('forbids wallet/seed/phrase outside export strings', () => {
    for (const [k, v] of Object.entries(copy)) {
      if (EXPORT_KEYS.has(k)) continue;
      expect(FORBIDDEN_OUTSIDE_EXPORT.test(v), `${k}=${v}`).toBe(false);
      expect(/\bprivate key\b/i.test(v), `${k} leaks private key`).toBe(false);
    }
  });

  it('export strings may name the private key; shop never promises cash-out', () => {
    expect(copy.exportWarning).toMatch(/private key/i);
    expect(copy.shopFundingNote).toMatch(/cannot be bought or cashed out/i);
    expect(copy.shopFundingNote).toMatch(/Income is not promised/);
  });

  it('UI source outside settings does not hardcode forbidden player-facing words', () => {
    const ui = join(process.cwd(), 'src', 'ui');
    for (const name of readdirSync(ui)) {
      if (!name.endsWith('.ts') || name === 'settings.ts') continue;
      const text = readFileSync(join(ui, name), 'utf8');
      // Player-facing string literals only (skip import paths).
      const withoutImports = text.replace(/from\s+['"][^'"]+['"]/g, '');
      const literals = [...withoutImports.matchAll(/(['"`])((?:\\.|(?!\1).)*)\1/g)].map(
        (m) => m[2] ?? '',
      );
      for (const lit of literals) {
        expect(FORBIDDEN_OUTSIDE_EXPORT.test(lit), `${name}: ${lit}`).toBe(false);
        expect(/\bprivate key\b/i.test(lit), `${name}: ${lit}`).toBe(false);
      }
    }
  });
});
