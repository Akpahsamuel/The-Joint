import type {
  AccountClient,
  DripStatus,
  TopupResult,
  ExchangeResponse,
  LoginRequest,
  LoginResponse,
  MeResponse,
  PowChallenge,
  SignupGoogleRequest,
  SignupRequest,
} from './types';
import { MockAccountClient } from './mock';
import { config } from '../config';
import { readSessionToken, writeSessionToken } from './token';

export class HttpAccountClient implements AccountClient {
  private token: string | null = readSessionToken();

  constructor(private readonly baseUrl: string) {}

  setSessionToken(token: string | null): void {
    this.token = token;
    writeSessionToken(token);
  }

  getSessionToken(): string | null {
    return this.token;
  }

  private async json<T>(path: string, init?: RequestInit): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(init?.headers as Record<string, string> | undefined),
    };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    const res = await fetch(this.baseUrl + path, {
      ...init,
      credentials: 'include',
      headers,
    });
    if (res.status === 204) return undefined as T;
    const body = (await res.json()) as T & { error?: string };
    if (!res.ok) throw new Error(body.error ?? `account server ${res.status}`);
    return body;
  }

  getPow(): Promise<PowChallenge> {
    return this.json('/pow');
  }

  async handleAvailable(name: string): Promise<boolean> {
    const r = await this.json<{ available: boolean }>(`/handle/${encodeURIComponent(name)}`);
    return r.available;
  }

  async signup(req: SignupRequest): Promise<{ ok: true; session: string }> {
    const r = await this.json<{ ok: true; session: string }>('/signup', {
      method: 'POST',
      body: JSON.stringify(req),
    });
    if (r.session) this.setSessionToken(r.session);
    return r;
  }

  async login(req: LoginRequest): Promise<LoginResponse> {
    const r = await this.json<LoginResponse>('/login', {
      method: 'POST',
      body: JSON.stringify(req),
    });
    if (r.session) this.setSessionToken(r.session);
    return r;
  }

  me(): Promise<MeResponse> {
    return this.json('/me');
  }

  async logout(): Promise<void> {
    try {
      await this.json<{ ok: true }>('/logout', { method: 'POST', body: '{}' });
    } finally {
      this.setSessionToken(null);
    }
  }

  googleStartUrl(): string {
    return this.baseUrl.replace(/\/$/, '') + '/auth/google/start';
  }

  async exchange(code: string): Promise<ExchangeResponse> {
    const r = await this.json<ExchangeResponse>('/auth/exchange', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
    if (!r.needsSignup && r.session) this.setSessionToken(r.session);
    return r;
  }

  async signupGoogle(
    req: SignupGoogleRequest,
  ): Promise<{ ok: true; handle: string; address: string; session: string }> {
    const r = await this.json<{ ok: true; handle: string; address: string; session: string }>(
      '/signup/google',
      { method: 'POST', body: JSON.stringify(req) },
    );
    if (r.session) this.setSessionToken(r.session);
    return r;
  }

  async resetRequest(email: string): Promise<void> {
    // Always 202 { ok: true } from the real server.
    await this.json('/password/reset-request', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    await this.json('/password/reset', {
      method: 'POST',
      body: JSON.stringify({ token, newPassword }),
    });
  }

  dripStatus(address: string): Promise<DripStatus> {
    return this.json(`/drip-status/${encodeURIComponent(address)}`);
  }

  topUp(): Promise<TopupResult> {
    return this.json('/topup', { method: 'POST', body: '{}' });
  }
}

let singleton: AccountClient | null = null;

export function createAccountClient(): AccountClient {
  if (!singleton) {
    singleton = config.useMockAccount
      ? new MockAccountClient()
      : new HttpAccountClient(config.accountUrl);
  }
  return singleton;
}

/** Tests can reset the singleton. */
export function resetAccountClientForTests(client?: AccountClient): void {
  singleton = client ?? null;
}
