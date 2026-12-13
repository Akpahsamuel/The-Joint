/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_RPC_URL?: string;
  readonly VITE_RPC_FALLBACK_URLS?: string;
  readonly VITE_ACCOUNT_URL?: string;
  readonly VITE_TOWN_PKG?: string;
  readonly VITE_VILLAGERS_PKG?: string;
  readonly VITE_CHAIN_ID?: string;
  readonly VITE_USE_MOCK_ACCOUNT?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
