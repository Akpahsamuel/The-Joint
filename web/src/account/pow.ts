/** Solve leading-zero-bit PoW (used by mock signup and tests). */
export async function validPow(
  challenge: string,
  nonce: string,
  difficulty: number,
): Promise<boolean> {
  const data = new TextEncoder().encode(`${challenge}:${nonce}`);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  let bits = 0;
  for (const b of hash) {
    for (let i = 7; i >= 0; i--) {
      if (((b >> i) & 1) === 0) bits++;
      else return bits >= difficulty;
    }
  }
  return bits >= difficulty;
}

export async function solvePow(challenge: string, difficulty: number): Promise<string> {
  for (let i = 0; i < 1 << 24; i++) {
    const nonce = i.toString(16);
    if (await validPow(challenge, nonce, difficulty)) return nonce;
  }
  throw new Error('pow solve failed');
}
