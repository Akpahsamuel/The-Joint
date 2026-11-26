import type { GnoJSONRPCProvider } from '@gnolang/gno-js-client';

/**
 * Read layer for town state.
 * Prefer Render JSON routes (docs/api/render-json.md). Falls back to qeval
 * single values when a path is missing.
 */
export class TownReads {
  constructor(
    private readonly provider: GnoJSONRPCProvider,
    private readonly townPkg: string,
  ) {}

  async renderJson<T = unknown>(path: string): Promise<T> {
    const raw = await this.provider.getRenderOutput(this.townPkg, path);
    // getRenderOutput may return the body alone or with wrappers; take JSON object text.
    const text = extractJson(raw);
    return JSON.parse(text) as T;
  }

  async town() {
    return this.renderJson('api/town');
  }

  async tavern(address: string) {
    return this.renderJson(`api/tavern/${address}`);
  }

  async season() {
    return this.renderJson('api/season');
  }

  async top() {
    return this.renderJson('api/top');
  }

  async topFarms() {
    return this.renderJson('api/topfarms');
  }

  async listings(offset: number, count: number) {
    return this.renderJson(`api/listings/${offset}/${count}`);
  }

  async villager(id: string) {
    return this.renderJson(`api/villager/${id}`);
  }

  async crew(address: string) {
    return this.renderJson(`api/crew/${address}`);
  }

  /** Single-value qeval for scalars when JSON is unavailable. */
  async evalInt(expr: string): Promise<bigint> {
    const raw = await this.provider.evaluateExpression(this.townPkg, expr);
    const m = /\((\d+)\s+int64\)/.exec(String(raw));
    if (!m) throw new Error(`could not parse int from qeval: ${String(raw).slice(0, 80)}`);
    return BigInt(m[1]!);
  }
}

function extractJson(raw: string): string {
  const s = String(raw).trim();
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start >= 0 && end > start) return s.slice(start, end + 1);
  return s;
}
