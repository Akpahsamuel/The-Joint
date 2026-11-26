import type { AccountClient, DripStatus, LoginResponse, PowChallenge, SignupRequest } from './types';

type Row = {
  handle: string;
  password: string;
  address: string;
  serverShare: string;
  funded: boolean;
};

/**
 * In-browser mock of the 19c account server for U1/U2.
 * Never used in production builds that set VITE_USE_MOCK_ACCOUNT=0.
 */
// PROVISIONAL(19c)
export class MockAccountClient implements AccountClient {
  private accounts = new Map<string, Row>();
  private byAddress = new Map<string, string>();
  private pow = new Map<string, { difficulty: number; used: boolean }>();

  async getPow(): Promise<PowChallenge> {
    const challenge = crypto.getRandomValues(new Uint8Array(16));
    const hex = [...challenge].map((b) => b.toString(16).padStart(2, '0')).join('');
    this.pow.set(hex, { difficulty: 8, used: false });
    return { challenge: hex, difficulty: 8 };
  }

  async handleAvailable(name: string): Promise<boolean> {
    const h = name.toLowerCase();
    if (!/^[a-z0-9_]{3,24}$/.test(h)) return false;
    return !this.accounts.has(h);
  }

  async signup(req: SignupRequest): Promise<{ ok: true }> {
    const handle = req.handle.toLowerCase();
    if (!/^[a-z0-9_]{3,24}$/.test(handle)) throw new Error('bad handle');
    if (this.accounts.has(handle)) throw new Error('handle taken');
    if (this.byAddress.has(req.address)) throw new Error('address taken');
    const p = this.pow.get(req.pow.challenge);
    if (!p || p.used) throw new Error('bad pow');
    if (!(await validPow(req.pow.challenge, req.pow.nonce, p.difficulty))) throw new Error('bad pow');
    p.used = true;
    this.accounts.set(handle, {
      handle,
      password: req.password,
      address: req.address,
      serverShare: req.serverShare,
      funded: true,
    });
    this.byAddress.set(req.address, handle);
    return { ok: true };
  }

  async login(handle: string, password: string): Promise<LoginResponse> {
    const row = this.accounts.get(handle.toLowerCase());
    if (!row || row.password !== password) throw new Error('invalid handle or password');
    return { address: row.address, serverShare: row.serverShare };
  }

  async dripStatus(address: string): Promise<DripStatus> {
    const h = this.byAddress.get(address);
    const row = h ? this.accounts.get(h) : undefined;
    return { funded: !!row?.funded, balanceUgnot: row?.funded ? 1_000_000 : 0 };
  }
}

async function validPow(challenge: string, nonce: string, difficulty: number): Promise<boolean> {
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

/** Solve easy PoW for tests / mock signup. */
export async function solvePow(challenge: string, difficulty: number): Promise<string> {
  for (let i = 0; i < 1 << 24; i++) {
    const nonce = i.toString(16);
    if (await validPow(challenge, nonce, difficulty)) return nonce;
  }
  throw new Error('pow solve failed');
}
