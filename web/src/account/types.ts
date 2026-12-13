/** Account-server contract — aligned with server/README.md. */
export type PowChallenge = { challenge: string; difficulty: number };

export type SignupRequest = {
  handle: string;
  email?: string;
  password: string;
  address: string;
  keyBlob: string; // base64 of 32-byte private key
  pow: { challenge: string; nonce: string };
};

export type LoginRequest = {
  handle?: string;
  email?: string;
  password: string;
};

export type LoginResponse = {
  handle: string;
  address: string;
  keyBlob: string;
  session: string;
};

export type ExchangeResponse =
  | { needsSignup: true; session: string }
  | {
      needsSignup: false;
      handle: string;
      address: string;
      keyBlob: string;
      session: string;
    };

export type SignupGoogleRequest = {
  session: string;
  handle: string;
  address: string;
  keyBlob: string;
  pow: { challenge: string; nonce: string };
};

export type MeResponse = {
  handle: string;
  address: string;
  email?: string;
  google?: boolean;
};

export type DripStatus = { funded: boolean; balanceUgnot: number };

/** Testnet top-up answer: toppedUp is false when the wallet could already pay. */
export type TopupResult = { toppedUp: boolean; balanceUgnot: number; txHash?: string };

export interface AccountClient {
  getPow(): Promise<PowChallenge>;
  handleAvailable(name: string): Promise<boolean>;
  signup(req: SignupRequest): Promise<{ ok: true; session: string }>;
  login(req: LoginRequest): Promise<LoginResponse>;
  me(): Promise<MeResponse>;
  logout(): Promise<void>;
  googleStartUrl(): string;
  exchange(code: string): Promise<ExchangeResponse>;
  signupGoogle(req: SignupGoogleRequest): Promise<{
    ok: true;
    handle: string;
    address: string;
    session: string;
  }>;
  resetRequest(email: string): Promise<void>;
  resetPassword(token: string, newPassword: string): Promise<void>;
  dripStatus(address: string): Promise<DripStatus>;
  /** Ask the server to send testnet GNOT again when the signed-in wallet cannot pay fees. */
  topUp(): Promise<TopupResult>;
  /** Remember JSON session token for Bearer (cookie may be Secure-only). */
  setSessionToken(token: string | null): void;
  getSessionToken(): string | null;
}
