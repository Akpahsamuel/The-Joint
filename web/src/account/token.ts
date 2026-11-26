/**
 * Session token from JSON responses. Sent as Authorization: Bearer when present.
 * Stored in sessionStorage (not localStorage) so a tab reload can call /me;
 * never stores keyBlob or passwords.
 */
const KEY = 'tt_session_token';

export function readSessionToken(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function writeSessionToken(token: string | null): void {
  try {
    if (!token) sessionStorage.removeItem(KEY);
    else sessionStorage.setItem(KEY, token);
  } catch {
    /* private mode */
  }
}
