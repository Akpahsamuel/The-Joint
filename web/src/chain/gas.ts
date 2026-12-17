import { config } from '../config';

/** Gas price on Onyx: 1 ugnot per 1000 gas (findings). */
export function feeForGasWanted(gasWanted: bigint): { gas_wanted: bigint; gas_fee: string } {
  const fee = gasWanted / 1000n;
  const ugnot = fee < 1n ? 1n : fee;
  return { gas_wanted: gasWanted, gas_fee: `${ugnot.toString()}ugnot` };
}

export const SETTLE_GAS = 27_000_000n;
export const DEFAULT_CALL_GAS = 30_000_000n;

/** The most any single game action pays in network fee (the default call's gas budget). */
export const ACTION_FEE_UGNOT = Number(DEFAULT_CALL_GAS / 1000n);

/**
 * Refuse an action the wallet cannot pay the network fee for, before it is sent.
 * An unknown balance is not refused: the chain still has the last word.
 */
export function feeRefusal(balanceUgnot: number | undefined, extraUgnot = 0): string | null {
  if (balanceUgnot === undefined || !Number.isFinite(balanceUgnot)) return null;
  const need = ACTION_FEE_UGNOT + Math.max(0, extraUgnot);
  if (balanceUgnot >= need) return null;
  const gnot = (u: number) => (u / 1_000_000).toFixed(3);
  return `Not enough ${config.gnotWord} for the network fee: this needs about ${gnot(need)} GNOT and your account has ${gnot(balanceUgnot)} GNOT.`;
}

/** A top-up waits for its transfer to land in a block, so it gets longer than a read. */
export const TOPUP_TIMEOUT_MS = 60_000;

/** Plain words for why the testnet top-up did not happen. */
export function topupFailText(serverError: string): string {
  if (/limit for today/i.test(serverError)) return 'The free top-up limit for today is used up. Try again tomorrow.';
  if (/funder below floor|daily drip cap|top-ups are off/i.test(serverError)) return 'Free top-ups are paused right now. Try again later.';
  return 'The free top-up did not go through. Try again in a moment.';
}
