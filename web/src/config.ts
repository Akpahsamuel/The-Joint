import { MAINNET_CHAIN_ID, defaultRpcFallbacks } from './chain/rpc-defaults';

/** Runtime config. Defaults point at the live Onyx deploy; build variables (VITE_CHAIN_ID=gnoland-1 and the paths) point it at mainnet. */
const LIVE_NS = 'g17wg7tk6az05tz7vu6qfkvzau6p30aezuct3nt3';
const CHAIN_ID = (import.meta.env.VITE_CHAIN_ID as string | undefined) ?? 'onyx-1';
const MAINNET = CHAIN_ID === MAINNET_CHAIN_ID;
export const config = {
  rpcUrl: (import.meta.env.VITE_RPC_URL as string | undefined) ?? 'https://rpc.onyx.testnets.gno.land:443',
  /** Tried in order when the RPC above fails at the network level (comma-separated). */
  rpcFallbackUrls: (import.meta.env.VITE_RPC_FALLBACK_URLS as string | undefined) || defaultRpcFallbacks(CHAIN_ID),
  accountUrl: (import.meta.env.VITE_ACCOUNT_URL as string | undefined) ?? 'http://127.0.0.1:8080',
  /** Deployed joint realm path (live on Onyx since 2026-11-27). */
  townPkg: (import.meta.env.VITE_TOWN_PKG as string | undefined) ?? `gno.land/r/${LIVE_NS}/jointv1`,
  /** Deployed villagers realm path. */
  villagersPkg: (import.meta.env.VITE_VILLAGERS_PKG as string | undefined) ?? `gno.land/r/${LIVE_NS}/villagersv1`,
  chainId: CHAIN_ID,
  /** True on gnoland-1: GNOT is real money, so the copy must say so. */
  isMainnet: MAINNET,
  /** How player-visible text names the coin: real GNOT on mainnet, testnet GNOT elsewhere. */
  gnotWord: MAINNET ? 'GNOT' : 'testnet GNOT',
  /** Gameplay settle gas-wanted (guard from findings). */
  settleGasWanted: 27_000_000n,
  defaultGasWanted: 30_000_000n,
  maxDepositUgnot: 100_000_000_000n,
  /** Use in-memory mock account server (U1/U2 until real 19c is wired). */
  useMockAccount: (import.meta.env.VITE_USE_MOCK_ACCOUNT as string | undefined) !== '0',
};
