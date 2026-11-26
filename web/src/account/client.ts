import type { AccountClient, DripStatus, LoginResponse, PowChallenge, SignupRequest } from './types';
import { MockAccountClient } from './mock';
import { config } from '../config';

// PROVISIONAL(19c)
export class HttpAccountClient implements AccountClient {
  constructor(private readonly baseUrl: string) {}

  private async json<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(this.baseUrl + path, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    });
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
  async signup(req: SignupRequest): Promise<{ ok: true }> {
    return this.json('/signup', { method: 'POST', body: JSON.stringify(req) });
  }

  // PROVISIONAL(19c)
  login(handle: string, password: string): Promise<LoginResponse> {
    return this.json('/login', { method: 'POST', body: JSON.stringify({ handle, password }) });
  }

  // PROVISIONAL(19c)
  dripStatus(address: string): Promise<DripStatus> {
    return this.json(`/drip-status/${encodeURIComponent(address)}`);
  }
}

export function createAccountClient(): AccountClient {
  // PROVISIONAL(19c)
  if (config.useMockAccount) return new MockAccountClient();
  return new HttpAccountClient(config.accountUrl);
}
