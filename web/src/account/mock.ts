import type {
  AccountClient,
  DripStatus,
  ExchangeResponse,
  LoginRequest,
  LoginResponse,
  MeResponse,
  PowChallenge,
  SignupGoogleRequest,
  SignupRequest,
} from './types';
import { validPow } from './pow';

type Row = {
  handle: string;
  email: string;
  password: string;
  address: string;
  keyBlob: string;
  googleSub: string;
  funded: boolean;
};

/**
 * In-browser mock of the account server for U2/U3.
 * Never used when VITE_USE_MOCK_ACCOUNT=0.
 */
// PROVISIONAL(19c)
export class MockAccountClient implements AccountClient {
  private accounts = new Map<string, Row>();
  private byAddress = new Map<string, string>();
  private byEmail = new Map<string, string>();
  private byGoogle = new Map<string, string>();
  private pow = new Map<string, { difficulty: number; used: boolean }>();
  private sessionHandle: string | null = null;
  private pendingGoogle = new Map<string, { sub: string; email: string }>();
  private exchangeCodes = new Map<string, { sub: string; email: string; handle?: string }>();
  private resetTokens = new Map<string, string>(); // token -> handle
  /** Test hook: last reset token issued. */
  lastResetToken: string | null = null;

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

  async signup(req: SignupRequest): Promise<{ ok: true; session?: string }> {
    const handle = req.handle.toLowerCase();
    if (!/^[a-z0-9_]{3,24}$/.test(handle)) throw new Error('bad handle');
    if (req.password.length < 10) throw new Error('bad password');
    if (this.accounts.has(handle)) throw new Error('handle taken');
    if (this.byAddress.has(req.address)) throw new Error('address taken');
    const email = (req.email ?? '').trim().toLowerCase();
    if (email && this.byEmail.has(email)) throw new Error('email taken');
    await this.consumePow(req.pow.challenge, req.pow.nonce);
    const row: Row = {
      handle,
      email,
      password: req.password,
      address: req.address,
      keyBlob: req.keyBlob,
      googleSub: '',
      funded: true,
    };
    this.accounts.set(handle, row);
    this.byAddress.set(req.address, handle);
    if (email) this.byEmail.set(email, handle);
    this.sessionHandle = handle;
    return { ok: true, session: 'mock-session' };
  }

  async login(req: LoginRequest): Promise<LoginResponse> {
    const id = (req.handle ?? req.email ?? '').trim().toLowerCase();
    let row: Row | undefined;
    if (req.handle) row = this.accounts.get(req.handle.toLowerCase());
    else if (req.email) {
      const h = this.byEmail.get(req.email.trim().toLowerCase());
      row = h ? this.accounts.get(h) : undefined;
    } else {
      row = this.accounts.get(id);
    }
    if (!row || !row.password || row.password !== req.password) {
      throw new Error('invalid credentials');
    }
    this.sessionHandle = row.handle;
    return {
      handle: row.handle,
      address: row.address,
      keyBlob: row.keyBlob,
      session: 'mock-session',
    };
  }

  async me(): Promise<MeResponse> {
    if (!this.sessionHandle) throw new Error('unauthorized');
    const row = this.accounts.get(this.sessionHandle);
    if (!row) throw new Error('unauthorized');
    return {
      handle: row.handle,
      address: row.address,
      email: row.email || undefined,
      google: !!row.googleSub,
    };
  }

  async logout(): Promise<void> {
    this.sessionHandle = null;
  }

  async sessionKey(): Promise<{ keyBlob: string }> {
    if (!this.sessionHandle) throw new Error('unauthorized');
    const row = this.accounts.get(this.sessionHandle);
    if (!row) throw new Error('unauthorized');
    return { keyBlob: row.keyBlob };
  }

  googleStartUrl(): string {
    // Mock: in-app path that issues a code (tests call issueGoogleCode).
    return '/auth/google/start';
  }

  /** Test helper: simulate Google callback producing a one-time code. */
  issueGoogleCode(opts: { sub: string; email: string; existingHandle?: string }): string {
    const code = [...crypto.getRandomValues(new Uint8Array(12))]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    this.exchangeCodes.set(code, {
      sub: opts.sub,
      email: opts.email.toLowerCase(),
      handle: opts.existingHandle,
    });
    return code;
  }

  async exchange(code: string): Promise<ExchangeResponse> {
    const rec = this.exchangeCodes.get(code);
    if (!rec) throw new Error('invalid or expired code');
    this.exchangeCodes.delete(code);
    if (rec.handle) {
      const row = this.accounts.get(rec.handle);
      if (!row) throw new Error('invalid or expired code');
      this.sessionHandle = row.handle;
      return {
        needsSignup: false,
        handle: row.handle,
        address: row.address,
        keyBlob: row.keyBlob,
        session: 'mock-session',
      };
    }
    const pending = [...crypto.getRandomValues(new Uint8Array(8))]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    this.pendingGoogle.set(pending, { sub: rec.sub, email: rec.email });
    return { needsSignup: true, session: pending };
  }

  async signupGoogle(
    req: SignupGoogleRequest,
  ): Promise<{ ok: true; handle: string; address: string; session?: string }> {
    const pending = this.pendingGoogle.get(req.session);
    if (!pending) throw new Error('invalid session');
    this.pendingGoogle.delete(req.session);
    if (this.byGoogle.has(pending.sub)) throw new Error('google account already linked');
    const handle = req.handle.toLowerCase();
    if (!/^[a-z0-9_]{3,24}$/.test(handle)) throw new Error('bad handle');
    if (this.accounts.has(handle)) throw new Error('handle taken');
    if (this.byAddress.has(req.address)) throw new Error('address taken');
    await this.consumePow(req.pow.challenge, req.pow.nonce);
    const row: Row = {
      handle,
      email: pending.email,
      password: '',
      address: req.address,
      keyBlob: req.keyBlob,
      googleSub: pending.sub,
      funded: true,
    };
    this.accounts.set(handle, row);
    this.byAddress.set(req.address, handle);
    this.byGoogle.set(pending.sub, handle);
    if (pending.email) this.byEmail.set(pending.email, handle);
    this.sessionHandle = handle;
    return { ok: true, handle, address: req.address, session: 'mock-session' };
  }

  async resetRequest(email: string): Promise<void> {
    const h = this.byEmail.get(email.trim().toLowerCase());
    if (!h) return;
    const token = [...crypto.getRandomValues(new Uint8Array(16))]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    this.resetTokens.set(token, h);
    this.lastResetToken = token;
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const h = this.resetTokens.get(token);
    if (!h) throw new Error('invalid or expired token');
    this.resetTokens.delete(token);
    if (newPassword.length < 10) throw new Error('bad password');
    const row = this.accounts.get(h);
    if (!row) throw new Error('invalid or expired token');
    row.password = newPassword;
  }

  async dripStatus(address: string): Promise<DripStatus> {
    const h = this.byAddress.get(address);
    const row = h ? this.accounts.get(h) : undefined;
    return { funded: !!row?.funded, balanceUgnot: row?.funded ? 1_000_000 : 0 };
  }

  private async consumePow(challenge: string, nonce: string): Promise<void> {
    const p = this.pow.get(challenge);
    if (!p || p.used) throw new Error('bad pow');
    if (!(await validPow(challenge, nonce, p.difficulty))) throw new Error('bad pow');
    p.used = true;
  }
}
