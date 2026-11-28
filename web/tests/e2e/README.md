# Real end-to-end (local only)

Drives the built web app against a **local** `gnodev` chain and the **real** account server.
Throwaway keys only. Never points at Onyx. Never prints mnemonics or keyBlobs.

## Prerequisites

- `gno`, `gnokey`, `gnodev` v1.8.0 on `PATH` (`export PATH="$HOME/.gno/bin:$PATH" GNOROOT="$HOME/.gno/src/gno"`)
- Google Chrome at `/Applications/Google Chrome.app/...` (or set `CHROME_PATH`)
- Go toolchain (to build `server/cmd/accountserver`)
- Node 20+

## Run

```bash
cd web
npm install
bash tests/e2e/run.sh
```

What it does:

1. Starts `gnodev local -no-web -no-watch -chain-id dev` with premined throwaway accounts
2. Runs `scripts/setns.sh` + deploy scripts (`MODE=broadcast`) for townmath, villagers, town, SetTown
3. Builds and starts the account server (Google off, SMTP off, PoW difficulty 8)
4. Builds the web app with `VITE_USE_MOCK_ACCOUNT=0` and starts `vite preview`
5. Playwright (system Chrome): signup → drip → create joint → hire, price, settle → BuyGood → BuyItem pack → AssignVillager, BuyRound, DayOff → BuyItem neon → reload → logout → login → a second farm account SetCrop
6. Local drip is 10 GNOT so the shop prices (pack 3, neon 2) fit. The shop copy does not quote a drip amount; it depends on the server setting.

Artifacts land under a temp scratch dir (printed at start). Logs redact `mnemonic=`.

## Not covered

- Real Google OAuth / SMTP
- Onyx or any public RPC
- ClaimPrize (needs a frozen season and a ranked winner; covered by the TxClient unit test)
- SellGood, ListGoods, BuyListing, CancelListing, UnassignVillager (unit tests build those transactions; the browser run uses SetCrop on a farm account and BuyGood on a joint)
