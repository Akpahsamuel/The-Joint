/** Password rules for signup / reset (min 10). */
export function passwordError(password: string): string | null {
  if (password.length < 10) return 'Use at least 10 characters.';
  if (password.length > 200) return 'Password is too long.';
  return null;
}

export type Strength = { score: 0 | 1 | 2 | 3 | 4; label: string };

export function passwordStrength(password: string): Strength {
  let score = 0;
  if (password.length >= 10) score++;
  if (password.length >= 14) score++;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
  if (/\d/.test(password)) score++;
  if (/[^a-zA-Z0-9]/.test(password)) score++;
  const capped = Math.min(4, score) as 0 | 1 | 2 | 3 | 4;
  const labels = ['too short', 'weak', 'okay', 'strong', 'stronger'] as const;
  return { score: capped, label: labels[capped]! };
}
