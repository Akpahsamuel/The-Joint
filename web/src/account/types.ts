/** Account-server contract. Marked provisional for easy swap with the Go server. */
// PROVISIONAL(19c)
export type PowChallenge = { challenge: string; difficulty: number };

// PROVISIONAL(19c)
export type SignupRequest = {
  handle: string;
  email?: string;
  password: string;
  address: string;
  keyBlob: string; // base64 of 32-byte private key
  pow: { challenge: string; nonce: string };
};

// PROVISIONAL(19c)
export type LoginRequest = {
  handle?: string;
  email?: string;
  password: string;
};

// PROVISIONAL(19c)
export type LoginResponse = {
  handle: string;
  address: string;
  keyBlob: string;
  session?: string;
};

// PROVISIONAL(19c)
export type ExchangeResponse =
  | { needsSignup: true; session: string }
  | {
      needsSignup: false;
      handle: string;
      address: string;
      keyBlob: string;
      session?: string;
    };

// PROVISIONAL(19c)
export type SignupGoogleRequest = {
  session: string;
  handle: string;
  address: string;
  keyBlob: string;
  pow: { challenge: string; nonce: string };
};

// PROVISIONAL(19c)
export type MeResponse = {
  handle: string;
  address: string;
  email?: string;
  google?: boolean;
};

// PROVISIONAL(19c)
export type DripStatus = { funded: boolean; balanceUgnot: number };

export interface AccountClient {
  // PROVISIONAL(19c)
  getPow(): Promise<PowChallenge>;
  // PROVISIONAL(19c)
  handleAvailable(name: string): Promise<boolean>;
  // PROVISIONAL(19c)
  signup(req: SignupRequest): Promise<{ ok: true; session?: string }>;
  // PROVISIONAL(19c)
  login(req: LoginRequest): Promise<LoginResponse>;
  // PROVISIONAL(19c)
  me(): Promise<MeResponse>;
  // PROVISIONAL(19c)
  logout(): Promise<void>;
  // PROVISIONAL(19c)
  /** Re-fetch keyBlob for a valid session when the device vault is empty. */
  sessionKey(): Promise<{ keyBlob: string }>;
  // PROVISIONAL(19c)
  googleStartUrl(): string;
  // PROVISIONAL(19c)
  exchange(code: string): Promise<ExchangeResponse>;
  // PROVISIONAL(19c)
  signupGoogle(req: SignupGoogleRequest): Promise<{
    ok: true;
    handle: string;
    address: string;
    session?: string;
  }>;
  // PROVISIONAL(19c)
  resetRequest(email: string): Promise<void>;
  // PROVISIONAL(19c)
  resetPassword(token: string, newPassword: string): Promise<void>;
  // PROVISIONAL(19c)
  dripStatus(address: string): Promise<DripStatus>;
}
