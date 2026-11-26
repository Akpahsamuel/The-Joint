const HANDLE_RE = /^[a-z0-9_]{3,24}$/;

export function normalizeHandle(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidHandle(raw: string): boolean {
  return HANDLE_RE.test(normalizeHandle(raw));
}

export function handleError(raw: string): string | null {
  const h = normalizeHandle(raw);
  if (h.length < 3) return 'Use at least 3 characters.';
  if (h.length > 24) return 'Keep it to 24 characters.';
  if (!HANDLE_RE.test(h)) return 'Letters, numbers and underscores only.';
  return null;
}
