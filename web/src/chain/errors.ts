/** Pull the realm panic text out of a client / TM2 error. */
export function realmPanicMessage(err: unknown): string {
  const anyErr = err as { message?: string; log?: string };
  const log = String(anyErr?.log ?? '');
  const fromLog = log.split('\n').find((l) => l.includes('VM panic:'));
  if (fromLog) {
    const i = fromLog.indexOf('VM panic:');
    return fromLog.slice(i + 'VM panic:'.length).trim();
  }
  const msg = String(anyErr?.message ?? err);
  const m = /VM panic:\s*(.+)/.exec(msg);
  if (m) return m[1]!.trim();
  // Prefer short town: / villagers: messages when present.
  const town = /(town|villagers):\s*[^\n]+/.exec(msg);
  if (town) return town[0]!;
  return 'Something went wrong on the chain.';
}
