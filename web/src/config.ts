/** Runtime config. Paths are placeholders until Task 20 (scratch deploy). */
export const config = {
  rpcUrl: (import.meta.env.VITE_RPC_URL as string | undefined) ?? 'https://rpc.onyx.testnets.gno.land:443',
  accountUrl: (import.meta.env.VITE_ACCOUNT_URL as string | undefined) ?? 'http://127.0.0.1:8080',
  /** Deployed joint realm path. After setns+deploy: gno.land/r/<ns>/jointv1. Local source path is gno.land/r/joint/town. */
  townPkg: (import.meta.env.VITE_TOWN_PKG as string | undefined) ?? 'gno.land/r/joint/town',
  /** After deploy: gno.land/r/<ns>/villagersv1. */
  villagersPkg: (import.meta.env.VITE_VILLAGERS_PKG as string | undefined) ?? 'gno.land/r/joint/villagers',
  chainId: (import.meta.env.VITE_CHAIN_ID as string | undefined) ?? 'onyx-1',
  /** Gameplay settle gas-wanted (guard from findings). */
  settleGasWanted: 27_000_000n,
  defaultGasWanted: 30_000_000n,
  maxDepositUgnot: 100_000_000_000n,
  /** Use in-memory mock account server (U1/U2 until real 19c is wired). */
  useMockAccount: (import.meta.env.VITE_USE_MOCK_ACCOUNT as string | undefined) !== '0',
};
