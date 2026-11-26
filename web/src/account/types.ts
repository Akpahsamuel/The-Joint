/** Account-server contract (19c). Marked provisional for easy swap. */
// PROVISIONAL(19c)
export type PowChallenge = { challenge: string; difficulty: number };

// PROVISIONAL(19c)
export type SignupRequest = {
  handle: string;
  password: string;
  address: string;
  serverShare: string; // base64
  pow: { challenge: string; nonce: string };
};

// PROVISIONAL(19c)
export type LoginResponse = { address: string; serverShare: string };

// PROVISIONAL(19c)
export type DripStatus = { funded: boolean; balanceUgnot: number };

export interface AccountClient {
  // PROVISIONAL(19c)
  getPow(): Promise<PowChallenge>;
  // PROVISIONAL(19c)
  handleAvailable(name: string): Promise<boolean>;
  // PROVISIONAL(19c)
  signup(req: SignupRequest): Promise<{ ok: true }>;
  // PROVISIONAL(19c)
  login(handle: string, password: string): Promise<LoginResponse>;
  // PROVISIONAL(19c)
  dripStatus(address: string): Promise<DripStatus>;
}
