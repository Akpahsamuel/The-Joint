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
import { MockAccountClient } from './mock';
import { config } from '../config';

// PROVISIONAL(19c)
export class HttpAccountClient implements AccountClient {
  constructor(private readonly baseUrl: string) {}

  private async json<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(this.baseUrl + path, {
      ...init,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    });
    if (res.status === 204) return undefined as T;
    const body = (await res.json()) as T & { error?: string };
    if (!res.ok) throw new Error(body.error ?? `account server ${res.status}`);
    return body;
  }

  // PROVISIONAL(19c)
  getPow(): Promise<PowChallenge> {
    return this.json('/pow');
  }

  // PROVISIONAL(19c)
  async handleAvailable(name: string): Promise<boolean> {
    const r = await this.json<{ available: boolean }>(`/handle/${encodeURIComponent(name)}`);
    return r.available;
  }

  // PROVISIONAL(19c)
  signup(req: SignupRequest): Promise<{ ok: true; session?: string }> {
    return this.json('/signup', { method: 'POST', body: JSON.stringify(req) });
  }

  // PROVISIONAL(19c)
  login(req: LoginRequest): Promise<LoginResponse> {
    return this.json('/login', { method: 'POST', body: JSON.stringify(req) });
  }

  // PROVISIONAL(19c)
  me(): Promise<MeResponse> {
    return this.json('/me');
  }

  // PROVISIONAL(19c)
  async logout(): Promise<void> {
    await this.json('/logout', { method: 'POST', body: '{}' });
  }

  // PROVISIONAL(19c) — server may expose this for vault-miss reload; adjust when confirmed.
  sessionKey(): Promise<{ keyBlob: string }> {
    return this.json('/session/key');
  }

  // PROVISIONAL(19c)
  googleStartUrl(): string {
    return this.baseUrl.replace(/\/$/, '') + '/auth/google/start';
  }

  // PROVISIONAL(19c)
  exchange(code: string): Promise<ExchangeResponse> {
    return this.json('/auth/exchange', { method: 'POST', body: JSON.stringify({ code }) });
  }

  // PROVISIONAL(19c)
  signupGoogle(
    req: SignupGoogleRequest,
  ): Promise<{ ok: true; handle: string; address: string; session?: string }> {
    return this.json('/signup/google', { method: 'POST', body: JSON.stringify(req) });
  }

  // PROVISIONAL(19c)
  async resetRequest(email: string): Promise<void> {
    await this.json('/password/reset-request', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  }

  // PROVISIONAL(19c)
  async resetPassword(token: string, newPassword: string): Promise<void> {
    await this.json('/password/reset', {
      method: 'POST',
      body: JSON.stringify({ token, newPassword }),
    });
  }

  // PROVISIONAL(19c)
  dripStatus(address: string): Promise<DripStatus> {
    return this.json(`/drip-status/${encodeURIComponent(address)}`);
  }
}

let singleton: AccountClient | null = null;

export function createAccountClient(): AccountClient {
  // PROVISIONAL(19c)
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
