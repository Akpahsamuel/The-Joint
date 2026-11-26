/** Gas price on Onyx: 1 ugnot per 1000 gas (findings). */
export function feeForGasWanted(gasWanted: bigint): { gas_wanted: bigint; gas_fee: string } {
  const fee = gasWanted / 1000n;
  const ugnot = fee < 1n ? 1n : fee;
  return { gas_wanted: gasWanted, gas_fee: `${ugnot.toString()}ugnot` };
}

export const SETTLE_GAS = 27_000_000n;
export const DEFAULT_CALL_GAS = 30_000_000n;
