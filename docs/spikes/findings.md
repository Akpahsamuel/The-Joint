# Spike findings (Task 0)

Measured 2026-11-23 with gno, gnokey, gnodev, gnoweb v1.8.0 (macOS arm64). Onyx (onyx-1) runs v1.8.0-rc.1 = commit fc79041f4 = the v1.8.0 tag (source: misc/deployments/onyx.gno.land/UPGRADES.md on branch chain/mainnet), so local results should match Onyx. Nothing was deployed to a public network. "Proved" means run against a local gnodev chain or `gno test` using a throwaway counter realm (deleted, not committed). Gas and storage numbers come from `gnokey maketx call` output (GAS USED, STORAGE DELTA).

Written by the controller from the Task 0 implementer's report. Re-run any command here before relying on a number.

## Test conventions

**Toolchain setup (not in AGENTS.md).** The release binaries have a CI path baked in as GNOROOT, so `gno test` fails with `could not import testing (unknown import path "testing")` and `gno doc` finds nothing. Fix:
```
git clone --depth 1 --branch v1.8.0 https://github.com/gnolang/gno.git ~/.gno/src/gno
export PATH="$HOME/.gno/bin:$PATH" GNOROOT="$HOME/.gno/src/gno"
```
The clone is the best source for examples: `$GNOROOT/examples/gno.land/{p,r}`, `$GNOROOT/docs/resources/*.md`, `$GNOROOT/gnovm/stdlibs`.

**gnomod.toml** (old gno.mod is gone), made by `gno mod init gno.land/p/tavern/townmath`:
```toml
module = "gno.land/p/tavern/townmath"
gno = "0.9"
```
`gno = "0.9"` is what every examples package uses in v1.8.0.

**Running tests.** From the repo root, `gno test ./realm/p/tavern/townmath -v` needs a `gnowork.toml` at the repo root (an empty file is enough; it enables workspace mode). Without it: `gnowork.toml file not found in current or any parent directory and gnomod.toml doesn't exists in current directory`. Inside a package dir, `gno test .` works without it only for packages with no local imports (a realm importing a p/ package needs the workspace file; scripts/setns.sh adds one to build copies). Proved (re-run by the controller):
```
=== RUN   TestSmoke
--- PASS: TestSmoke (0.00s)
--- GAS:  349888
ok      ./realm/p/tavern/townmath 	0.87s
```
`gno fmt` prints to stdout; use `-w` to write, `-diff` to fail on a diff. `gno lint` is silent when clean. Run `gno lint` on realms: a bad cross-realm call was otherwise caught only at gnodev deploy time.

**Test function shapes.**
- Pure code and p/ packages: `func TestX(t *testing.T)`. p/ packages cannot declare crossing functions, so townmath stays plain code.
- Anything calling a crossing realm function: `func TestX(cur realm, t *testing.T)` and call as `Ping(cross(cur))` (example: `$GNOROOT/examples/gno.land/r/demo/counter/counter_test.gno`).
- Realm function signature: `func Ping(cur realm) int` (or `_ realm` if unused).
- A realm calling another realm: `spike.Who(cross(cur))`. Bare `cross` in realm code is a type error (`cannot use cross (value of type func(rlm realm) realm) as spike.realm`); bare `cross` is only for filetests whose main() has no cur.
- p/ helpers that need a realm handle take `_ int, rlm realm`; call `f(0, cur, ...)`.

**Asserting aborts.** `uassert.AbortsContains(t, cur, "msg", func(cur realm){...})` and `uassert.PanicsContains(t, cur, "msg", func(){...})` take `rlm` as the 2nd arg and run the callback through `cross(rlm)`. That shifts the caller: inside them `cur.Previous()` was the realm itself, so an `IsUserCall()` guard fired (`only user-call`). Calling `Pay(cur)` non-crossing inside PanicsContains failed with `frame not found: cannot seek beyond origin caller override`. What works is the builtin `revive`:
```go
func abortsContains(t *testing.T, substr string, f func()) {
	t.Helper()
	r := revive(f) // catches a panic, returns its value, nil if none
	if r == nil { t.Fatalf("expected abort containing %q, got none", substr) }
	if !strings.Contains(ufmt.Sprintf("%v", r), substr) { t.Fatalf("abort %v lacks %q", r, substr) }
}
testing.SetRealm(testing.NewUserRealm(alice))
abortsContains(t, "min 1000000ugnot", func() { Pay(cross(cur)) })
```

**Setting the caller** (`import "testing"`):
```go
testing.SetRealm(testing.NewUserRealm(alice))                  // user call, also sets OriginCaller
testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/other")) // caller is another realm
testing.SetOriginSend(chain.NewCoins(chain.NewCoin("ugnot", 2000000)))
```
Test addresses: `testutils.TestAddress("alice")` from `gno.land/p/nt/testutils/v0`. After SetRealm, the test's own `cur.Address()` becomes the user's address; the realm address is `chain.PackageAddress("gno.land/r/dev/spike")`.

**Other API notes.**
- `avl.Tree.Get(key)` returns a single `any` (nil if missing), not (any, bool). `Has` exists. `Remove` returns (value, removed).
- `ufmt.Sprintf("%v", []string{})` is unsupported (`%!v((unhandled))`).
- Packages: `chain`, `chain/banker`, `chain/runtime`, `chain/runtime/unsafe` (no `std`).

## Realm tests from a separate test package (Task 5)

- Module path for realm tests is an r-path (`gno.land/r/tavern/tests/town`, package `town_test`) because on chain a p package may not import an r package. Import the realm with an explicit alias (`town "gno.land/r/tavern/town"`) so the tests still compile after `setns.sh` renames the package to `town<ver>`.
- `testing.SetRealm(testing.NewUserRealm(addr))` works only when called in the test body itself. The override is tied to the calling frame; calling it from a helper made the admin check fail ("admin only"). Never wrap SetRealm in a helper.
- A test package cannot build a realm struct literal (`&town.Tavern{...}`: "cannot allocate ... in realm"); compare fields one by one.
- Package `init` runs with an empty caller in the test VM (`addr=""`). On chain it is the deployer.
- Time: `ctx := testing.GetContext(); ctx.Time = ctx.Time.Add(...); testing.SetContext(ctx)`. The context resets to 1234567890 each test, but realm state carries over between tests: use unique addresses per test and restore any params a test changes.
- `ownable` (gno.land/p/nt/ownable/v0) v1.8.0 API: `NewWithAddress(addr)`, `OwnedBy`, `Owner`.
- setns must also rewrite `package <name>` to `package <name><ver>` for realms (a realm's package name must equal the last element of its path).

## Caller and realm identity

Proved on local gnodev (keys are throwaway). Realm function:
```go
func Who(cur realm) string {
	prev := cur.Previous()
	return ufmt.Sprintf("prev.addr=%s prev.pkg=%q isUserCall=%v isCode=%v isUser=%v | cur.addr=%s cur.pkg=%q | height=%d time=%d",
		prev.Address(), prev.PkgPath(), prev.IsUserCall(), prev.IsCode(), prev.IsUser(),
		cur.Address(), cur.PkgPath(), runtime.ChainHeight(), time.Now().Unix())
}
```
From a user: `prev.addr=<user> prev.pkg="" isUserCall=true isCode=false isUser=true | cur.addr=g19kz4...6asx cur.pkg="gno.land/r/dev/spike" | height=3 time=1795473783`

From a realm (user calls `spikecaller.Relay`, which does `spike.Who(cross(cur))`): `prev.addr=g1cl8g...g5np prev.pkg="gno.land/r/dev/spikecaller" isUserCall=false isCode=true isUser=false | ...`

So `cur.Previous().Address()` is the caller, `PkgPath()` is "" for a user and the package path for a realm, and `IsUserCall()` separates them. A realm's address derives from its path.
- `unsafe.OriginCaller()` equals the user on a direct call. `runtime.AssertOriginCall()` passes directly and fails via a realm with `invalid non-origin call`.
- A second key calling the same function shows its own address as prev, so an operator key is just another caller. `cur.Previous().Address()` is the operator, never the player; the realm must check the approval itself.
- Aborted txs return `Data: <panic message>`, roll back state, and return coins sent.

**Native session keys (new in v1.8.0, relevant to the operator layer).** `gnokey maketx session create|revoke|revokeall` and `runtime.GetSessionInfo()`. Proved:
```
gnokey maketx session create -pubkey <session-pubkey> -allow-paths "vm/exec:gno.land/r/dev/spike" -expires-at 24h -spend-limit 20000000ugnot ... <master-key>
gnokey maketx call -master <master-key> -pkgpath gno.land/r/dev/spike -func SessionInfo ... <session-key>
```
- A session-signed call arrives with `cur.Previous().Address()` = the MASTER address, IsUserCall true, and GetSessionInfo = (isSession=true, sessionAddr, expiresAt).
- The chain enforced `-allow-paths`: a call to `gno.land/r/dev/spikenft` returned `session not allowed error`.
- A `-spend-limit` is needed even for gas (`session has no spend limit (attempted 1000000ugnot)`). It covers gas and sent coins: sending 3000000ugnot worked, 30000000ugnot was refused.
- The session address must be a fresh unfunded account (`session key address collides with existing account`).
- Consequence: a session call can spend the master's GNOT within the limit, and the realm sees the player. A realm wanting gold-only automation must check isSession and refuse GNOT/NFT-moving calls. Adena support is unknown (see Unresolved).

## Time in tests

Test defaults: height 123, time 1234567890. Proved:
```go
h0 := runtime.ChainHeight(); t0 := time.Now()
testing.SkipHeights(10)      // 123 -> 133, time +50s (5s per height, from the stdlib source)
ctx := testing.GetContext(); ctx.Time = time.Unix(1_800_000_000, 0); ctx.Height = 1000
testing.SetContext(ctx)      // absolute set
testing.SetHeight(2000)      // height only
```
- SkipHeights assumes 5 s/block. Real Onyx blocks take about 3.5 s: heights 1362000 and 1362100 had block times 22:31:33.02Z and 22:37:20.77Z (347.7 s for 100 blocks). Formulas must not convert height to seconds. Use `time.Now()` (block time, seconds) with a catch-up cap; use height only for ordering.
- On chain, `time.Now().Unix()` matched wall-clock and `runtime.ChainHeight()` is block height. Use SetContext when a test needs an exact timestamp.

## Banker (receive and pay GNOT)

Imports: `chain`, `chain/banker`, `chain/runtime/unsafe`. Code proved:
```go
func Pay(cur realm) string {
	if !cur.Previous().IsUserCall() { panic("only user-call") }
	sent := unsafe.OriginSend()
	if len(sent) != 1 { panic("send exactly one coin type, got " + sent.String()) }
	if sent[0].Denom != "ugnot" { panic("only ugnot, got " + sent[0].Denom) }
	if sent[0].Amount < 1000000 { panic("min 1000000ugnot, got " + sent.String()) }
	paid += sent[0].Amount
	return "ok"
}
func Payout(cur realm, to address, amt int64) string {
	bk := banker.NewBanker(banker.BankerTypeRealmSend, cur)
	if bk.GetCoin(cur.Address(), "ugnot") < amt { panic("insufficient realm balance") }
	bk.SendCoins(cur.Address(), to, chain.NewCoins(chain.NewCoin("ugnot", amt)))
	return "ok"
}
```
Local chain results (flag `-send`):
- `Pay`, no send: abort `send exactly one coin type, got `.
- `Pay -send 5ugnot`: abort `min 1000000ugnot, got 5ugnot`.
- `Pay -send 2000000uatom`: refused by the chain before the realm ran (`insufficient coins error`; sender holds no uatom).
- `Pay -send 3000000ugnot`: OK. Event `{"from":<user>,"to":<realm addr>,"coins":[{"denom":"ugnot","amount":3000000}]}`. `gnokey query bank/balances/<realm addr>` returned `3000000ugnot`.
- `Payout` 1000000 to another key: OK. Realm balance 2000000, recipient credited.
- `Payout` 99000000000: abort `insufficient realm balance` (our own check).
- user to `spikecaller.RelayPay -send 2000000ugnot` to `Pay`: abort `only user-call`.

Notes:
- There is no "payable" marker. Any crossing function receives attached coins whether or not it checks. A function not meant to take money must reject non-empty `unsafe.OriginSend()`, or coins get stuck in the realm.
- Checks a payable function needs: `IsUserCall()` (not `IsUser()`), `len(sent)==1`, denom "ugnot", exact amount (`==` if it must be exact). Failed txs return coins.
- `banker.BankerTypeOriginSend` exists; it needs `cur.Previous().IsUserCall()` and cannot be stored in realm state.
- Storage deposit is charged to the tx signer, not the realm.
- In `gno test` the VM does not credit the realm on SetOriginSend. Credit it with `testing.IssueCoins(chain.PackageAddress("gno.land/r/dev/spike"), chain.NewCoins(chain.NewCoin("ugnot", 2000000)))`; `banker.NewReadonlyBanker().GetCoin(addr,"ugnot")` then works.
- In `gno test` a banker overspend is a Go panic that `revive` cannot catch and the whole run dies. Always check the balance in realm code first and test that check.
- A RealmSend banker is an irrevocable spending capability. Create it inside the paying function; never store it.

## GRC721 transfers

`gno.land/p/nt/grc721/v0` in v1.8.0 is a token + ledger + teller API, not the old NewBasicNFT. Proved (`gno test` PASS, then run on the local chain):
```go
var ( tok *grc721.Token; led *grc721.PrivateLedger; teller grc721.Teller; admin address )
func init(cur realm) {
	admin = cur.Previous().Address() // deployer
	tok, led = grc721.NewToken("Spike Villager", "SPV", 0, cur) // 0 is a seqid.ID; cur must be the live handle
	teller = led.CallerTeller()
}
func Mint(cur realm, to address, id string) {
	if cur.Previous().Address() != admin { panic("admin only") }
	if err := led.Mint(to, grc721.TokenID(id)); err != nil { panic(err) }
}
func TransferFrom(cur realm, from, to address, id string) { // signed by owner or approved spender
	if err := teller.TransferFrom(0, cur, from, to, grc721.TokenID(id)); err != nil { panic(err) }
}
func Approve(cur realm, to address, id string) {
	if err := teller.Approve(0, cur, to, grc721.TokenID(id)); err != nil { panic(err) }
}
func SetApprovalForAll(cur realm, operator address, approved bool) {
	if err := teller.SetApprovalForAll(0, cur, operator, approved); err != nil { panic(err) }
}
```
- Signatures: `NewToken(name, symbol string, id seqid.ID, rlm realm) (*Token, *PrivateLedger)`; `(*PrivateLedger).Mint(to address, tid TokenID) error`, `Burn(tid)`, `TransferFrom(spender, from, to, tid)`; teller `TransferFrom(_ int, rlm realm, from, to address, tid TokenID) error`, `Approve(_ int, rlm realm, to address, tid TokenID) error`, `SetApprovalForAll(_ int, rlm realm, operator address, approved bool) error`; reads `OwnerOf(tid) (address, error)`, `BalanceOf(addr) (int64, error)`, `GetApproved`, `IsApprovedForAll`, `TotalSupply`. No SafeTransferFrom. Errors are returned, so the realm wrapper must `panic(err)` to roll back.
- `led.CallerTeller()` resolves the actor as `rlm.Previous().Address()` and only works inside the token's own realm. The teller lived in a package global across txs.
- Token id is `<realm pkgpath>.<SYMBOL>.<seqid>`. Mint emits Transfer with from:"", burn with to:"".
- Local results: admin mint OK; non-admin mint aborts `admin only`; owner transfer OK and OwnerOf updates; non-owner transfer aborts `caller is not token owner or approved`; owner Approve then the spender TransferFrom OK.
- Gas: mint 5.2M, transfer 6.3M, approve 5.8M, approved transfer 6.6M. First mint stored 2109 bytes.
- Extension packages exist (`grc721/enumerable/v0`, `metadata/v0`, `royalty/v0`); enumerable stores per-owner lists on chain and costs more storage. Only the core is needed.

## Gas and storage per record

Local gnodev chain, `gnokey maketx call`, one tx per call unless stated. Onyx storage price is 100ugnot per byte (`gnokey query params/vm:p:storage_price -remote https://rpc.onyx.testnets.gno.land:443` returned "100ugnot"). Per-message deposit cap `vm:p:default_deposit` is 100000000ugnot; raise with `-max-deposit`.

| operation (200-byte value) | gas per call | storage per call | deposit per call |
| --- | --- | --- | --- |
| Ping (counter++) | 1.5M to 1.9M | 0 to 5 B | about 0 |
| avl.Tree.Set, 200-byte string | 4.7M first, then 5.0M rising to 6.6M by the 20th | 1225 first, then 2177 to 2226 | about 0.22 GNOT |
| avl.Tree.Set, 1-byte string | 4.3M first, then 4.5M to 6.2M | 1023 first, then 1980 | about 0.20 GNOT |
| avl.Tree.Set, struct (about 200 B content) | 4.8M first, up to 6.7M | 2162 first, then 3117 to 3135 | about 0.31 GNOT |
| append 200-byte string to package-level []string | 2.5M first, +about 10K per element | 586 first, then 266 | 0.027 GNOT |
| set map[int]string entry, 200-byte value | 2.5M, +about 11.5K per entry | 318 first, then 307 | 0.031 GNOT |
| NFT mint / transfer / approve | 5.2M / 6.3M / 5.8M | 2109 (first) / 5 / 1061 | 0.21 / 0.0005 / 0.11 GNOT |

20-call sequences:
- 20 separate avl 200-byte inserts: 134.4M gas total (avg 6.7M), 42954 bytes = 4.30 GNOT.
- 20 separate struct inserts: 135.3M gas, 61645 bytes = 6.16 GNOT.
- The same 20 struct inserts in ONE tx: 23.8M gas, 62528 bytes (deposit unchanged, 6.25 GNOT). About 5.7x less gas than separate txs. This is the saving ApplyBatch can expect; batching does not reduce storage.
- 20 existing records mutated in one tx (Gold++): 19.1M gas, 468 bytes. One record alone: 4.6M gas. Fixed per-tx overhead is about 1.1M to 1.5M gas.
- Onyx gas price: `gnokey query auth/gasprice` returned gas 1000, price 1ugnot (1 ugnot per 1000 gas). A 6.7M-gas call costs about 6700ugnot (0.0067 GNOT). Storage deposit dominates cost, not gas.
- Onyx block gas limit: MaxGas 3000000000 (from /consensus_params), MaxTxBytes 1000000. A 24M-gas batch is under 1% of a block.

Deploying a package (`gnokey maketx addpkg`, local gnodev, throwaway key, a tiny one-function package):
- `-gas-wanted 5000000` succeeded: GAS USED 3,027,409, STORAGE DELTA 1790 bytes, deposit 179000ugnot (0.179 GNOT). `-gas-wanted 500000` failed with `out of gas error`; gnokey suggested 3,178,790 (used + 5%).
- A package containing only `_test.gno` files is rejected: `package has no production .gno files`.
- Two attempts at 2,900,000 and 3,030,000 failed for reasons not diagnosed, so use 3.2M or more for a tiny package. Real packages are larger: measure each with `-simulate only` on Onyx before the real addpkg, and use at least 10M for the town realm.
- Gas for `Settle` (test VM only, Task 6): a 1000-hour abandoned settle costs about 2.4M gas more than a same-hour settle (whole test 6.17M vs 3.77M baseline); the 24-hour cap bounds it. Real on-chain gas is measured at the first deploy (Task 7).

Implications:
- Each avl entry costs about 2 KB of storage whatever the value size, about 8x a slice element or map entry for 200 B of payload. A tavern record in an avl tree locks about 0.31 GNOT, paid by the tx signer (the player on a direct call).
- A plain slice or map is much cheaper per record (about 270 to 310 B) but its gas grows linearly with size (about +10K gas per element). Fine for small bounded collections only.
- Likely shape if cost matters: an avl tree keyed by bucket (16 to 64 records per bucket) to amortise node overhead. Re-measure in Tasks 5 and 9 against the real record layout.

## Deploying: tests and package rules

Measured on local gnodev (v1.8.0, throwaway key), a tiny package with one production file and one ~300-byte `_test.gno`:
- `addpkg -pkgdir` uploads the test file and the node lists it (`gnokey query vm/qfile`). It added no storage deposit (1904 bytes, 190400ugnot either way) but about 640k extra gas (3.23M vs 2.59M). So deploy from the tests-free copy: `scripts/setns.sh <ns> <ver>` writes `build/<ns>-<ver>/` (with tests, for `gno test`) and `build/<ns>-<ver>-deploy/` (no `*_test.gno` or `*_filetest.gno`, no gnowork.toml).
- The package `name` in the source must equal the last element of its path, or addpkg fails with "invalid package path".
- `gno.land/p/<name>/...` and `gno.land/r/<name>/...` need `<name>` to be an address or a registered namespace. Use the owner's address as the namespace: `scripts/setns.sh g17wg7tk6az05tz7vu6qfkvzau6p30aezuct3nt3 v1` (address is lowercase alphanumeric, so it passes the script's validation).
- gnodev needs a workspace dir (`-C <dir>` with a `gnowork.toml`).

## Faucet and wallet

OWNER-PENDING. Step 6 is the owner's; nothing below was tested.
- Network: Onyx, chain onyx-1, RPC https://rpc.onyx.testnets.gno.land:443 (alias https://rpc.latest.testnets.gno.land:443). Re-checked 2026-11-23: /status returns network onyx-1 and /abci_info returns a live height (about 1362128). The docs say Onyx has a faucet and open transfers; mainnet has no faucet. Staging is down.
- Faucet URL: not recorded (the owner funded the wallet; local docs mention https://faucet.gno.land).
- Owner address: `g17wg7tk6az05tz7vu6qfkvzau6p30aezuct3nt3` (public address only, never the key phrase). Verified on Onyx 2026-11-23 with `gnokey query bank/balances/<addr> -remote https://rpc.onyx.testnets.gno.land:443`: `300000000ugnot` (300 GNOT), account_number 1975, sequence 0, public_key null (the account has not sent a transaction yet).
- Spike keys were throwaway keys in a scratch keybase outside the repo; the owner's keybase was not touched.

## Adena wallet

OWNER-PENDING. Facts below are from docs.adena.app (read 2026-11-23), not tested here.
- window.adena; AddEstablish(name) connects; GetAccount(); SwitchNetwork(chainId) / AddNetwork({chainId, chainName, rpcUrl}); events changedAccount and changedNetwork; npm @adena-wallet/sdk.
- DoContract({messages:[{type:"/vm.m_call", value:{caller, send, pkg_path, func, args}}], memo}) signs and broadcasts. No arbitrary message signing. One pop-up per transaction.
- The m_call fields match what gnokey sends, so an empty send is "".

Unverified, OWNER-PENDING (test with the owner's extension on Onyx):
- Adding onyx-1 with AddNetwork (docs list test3, test2, dev).
- A working non-empty send format (probably "1000000ugnot"; gnokey `-send 3000000ugnot` uses that format, which supports the guess).
- How gas inputs are set for DoContract.
- The exact error text when a second pop-up is requested while one is pending (docs say error 1001).
- Whether Adena supports the native session accounts above.

## Unresolved

- Onyx itself: all spikes ran on gnodev (same commit as Onyx). Gas and storage come from the local chain; metering is deterministic so they should match, but no real deploy has confirmed it. Storage price, gas price and block gas limit were read from Onyx RPC.
- Adena and the faucet: see the OWNER-PENDING sections.
- Event feed: the docs say there is no event subscription (subscribe not served; tx_search and block_search not served; lookup by exact tx hash only; use gnolang/tx-indexer). Source: `$GNOROOT/docs/resources/rpc-endpoints.md`. The Go operator server must poll blocks or run an indexer. Not proved against Onyx.
- Operator batch: the identity part is proved (a separate key shows as cur.Previous().Address()) and batch gas is proved for 20 records (23.8M). Not tested: batches that call other realms, batches larger than 20, the real ApplyBatch code.
- Native session accounts for the operator layer: proved on gnodev. Not checked: Adena create or sign support, whether a dApp page can create them, revoke behaviour mid-batch, behaviour on Onyx. Needs an owner decision before the operator layer is built.
- GRC721 on a real chain with many tokens, and enumerable-extension storage cost.
- Go-in-Gno compatibility of the shared formulas: only `1+1 == 2` was run. The real check is Task 1 (townmath).
- Test VM vs chain differences seen: the test VM does not credit realm balance on SetOriginSend, and overspend in the test banker is an uncatchable Go panic. Others not enumerated.
- `gno doc` does not work with the release binary unless GNOROOT points at a clone.

## Snapshot ring spike (v3 Task 11, local gnodev v1.8.0, throwaway key, scratch realm)

Scratch realm: pub record of 18 int64 fields plus a 12-byte name in an avl.Tree keyed by a 40-char address string; incremental pubCount and totalWeight; a `[24]snapshot{Hour, Pubs, TotalWeight int64; Set bool}` ring indexed by hour%24. Gas in millions; deposit = bytes x 100 ugnot. Tree depth about 6 at 51 pubs, about 8 at 204.

| measurement | gas | storage bytes | deposit (GNOT) |
|---|---|---|---|
| deploy of the scratch realm | 10.57M (needs -gas-wanted above 10M) | 27838 | 2.78 |
| Touch, first-ever write of a ring slot | 5.59M | 33 first slot, then 2 each | 0.003 / 0.0002 |
| Touch, new hour into a written slot, or same hour again | 5.29M | 0 | 0 |
| Settle with ring, 24 h, pub already modified | 6.40M | 0 | 0 |
| Settle with ring, 24 h, fresh pub, depth 6 / 8 | 6.73M / 7.05M | 19 / 18 | 0.002 |
| Settle with ring, 1 h, depth 6 / 8 | 4.70M / 5.02M | 0 | 0 |
| fallback Settle (no ring), 24 h, modified pub | 4.49M | 0 | 0 |
| fallback 24 h fresh pub, depth 6 / 8 | 4.83M / 5.00M | 18 | 0.002 |
| CreatePub 1st / 2nd / 10th / 50th / 204th | 4.01M / 4.25M / 6.49M / 7.49M / 8.58M | 3082 / 4064 / 4089 / 4096 / 4118 | 0.31 / 0.41 / 0.41 / 0.41 / 0.41 |
| 100 Touches over hours 100..199 | 5.59M first 24 then 5.29M | 81 total, then 0 | 0.008 |
| 20 ring Settles, 24 h, ONE tx / 20 txs | 27.99M / 155.7M | 792 / 696 | |
| 20 fallback Settles, 24 h, ONE tx / 20 txs | 23.83M / 103.4M | 744 / 606 | |
| CreateMany, 40 pubs in one tx | about 39M (about 1M per pub vs 7.5M to 8.6M separately) | 4106 per pub | 0.41 per pub |

Conclusions: storage stops growing once the ring is full (about 100 bytes in total). The ring costs +0.65M gas per Touch (+13 to 19%), about +2M per 24-hour settle in its own tx (+40%), only about +0.2M per extra pub inside a batch. Batching 20 settles in one tx is 4.3x to 5.6x cheaper in gas; storage is the same. A pub record costs about 4.1 KB, or 0.41 GNOT, paid by the signer: every new player needs about 0.5 GNOT of faucet funds before CreateTavern or CreateFarm. CreatePub gas grows about 0.5M per doubling of pub count. Cost in GNOT is tiny (gas 1 ugnot per 1000 gas, so +2M gas is about 0.002 GNOT).

Gas headroom is the risk: one 24-hour ring settle already uses 6.4M to 7.05M of a 10M gas-wanted with only a placeholder formula; the real settle plus a trade in the same tx may not fit. Cuts not yet measured: skip the ring write when the slot already holds the same values (a write costs 0.65M even if unchanged), and batch settles through the operator layer. FALLBACK RULE: if the integrated real settle exceeds about 9M gas on gnodev, fall back to the per-pub formula with a gentle shrink.

Errors seen: `-no-examples` on gnodev breaks imports (run gnodev with examples); a 10M gas-wanted fails a deploy of this size (use 15M or more; deploy of the real town realm will need more); SettleMany of 20 pubs at 24 h needs about 26M gas; use -max-deposit 1000000000ugnot. Not measured: the real settle formula, Onyx, real clock hours, concurrent callers, other-realm batches, lower -max-deposit values, per-hour slot read cost.

## Real gas of the pool realm (v3 Task 13, local gnodev v1.8.0, throwaway keys, 10 s per game hour)

"Old" is the realm before the pool (commit 7fb3364) deployed on the same chain.

| operation | new (pool + ring) | old (per-pub formula) |
|---|---|---|
| 24-hour Settle, 1 pub (first call, includes the day seed) | 15.58M | 12.27M |
| 24-hour Settle, 30 pubs | 16.61M (16.06M for another pub) | 13.15M |
| Settle in the same hour (credits nothing) | 5.46M | 4.68M |
| CreateTavern, 1st pub / 30th pub | 8.14M / 11.10M | 7.05M / 10.0M |
| SetPrice, same hour / when it also settles hours | 9.60M / about 14.9M | 8.4M / 11.8M |
| deploy townmath | 33.0M gas, 47318 bytes | |
| deploy town | 52.7M gas, 83537 bytes | |

- A 30M gas-wanted is NOT enough to deploy either package. Use at least 60M for town and 40M for townmath, and always run `-simulate only` against Onyx first.
- Any settle that credits at least one hour costs 13 to 14M regardless of pub count: per-transaction overhead dominates. The pool adds about 3.4M (about +25%) per settle, independent of the number of pubs.
- GNOT cost is small: 16.6M gas is about 0.017 GNOT at 1 ugnot per 1000 gas.
- OPEN: every settle that credits hours grows storage by about 460 to 550 bytes (also in the old realm). Probably the leaderboard slice or an avl rewrite. A leak at 0.05 GNOT per settle forever would be a real cost; being investigated.
- OPEN, product risk: Adena's docs show no way to set gas for `DoContract`. If its default gas-wanted is below about 17M, every settle and SetPrice from the browser fails. Test on the first scratch deploy with the owner's extension.

## Real gas of farms, Town Farm and deploys (v3 Task 14, local gnodev v1.8.0, throwaway keys, 10 s per game hour)

| call | gas | storage |
|---|---|---|
| deploy townmath | 34.87M | 48507 B (4.85 GNOT deposit) |
| deploy town | 68.95M | 106618 B (10.66 GNOT deposit) |
| CreateTavern / CreateFarm | 8.46M / 6.83M-7.39M | 3448 B / 4410-4413 B |
| BuyGood first / repeat / new day (incl. 24 h pub settle) | 11.62M / 10.70M / 17.45-17.72M | 80 B / 0 / 84 then 2 B |
| SellGood first / repeat | 9.95M / 9.61M | 36 B / 0 |
| SetCrop first / repeat | 7.88M / 7.54M | 48 B / 0 |
| 24 h farm Settle | 9.62M | 2 B |
| same-hour farm Settle | 5.25M | 0 |

- Deploying town needs at least 80M gas-wanted (the earlier 60M figure is no longer enough); townmath at least 40M. Deposit for a full deploy is about 15.5 GNOT, and a new version name pays it again: budget the 300 GNOT wallet for at most a handful of full deploys.
- Largest gameplay tx so far: 17.7M (under the 25M guard). Repeat calls add 0-6 bytes: no leak.
- Method note: gnodev stamps the first block after an idle gap with the previous block's time; send a dummy tx first when timing hours.

### Update after the Task 14 fix round (hops in Brew, price ramp, carried harvest remainder)
Deploy: townmath 36.44M gas / 49,890 B; town 71.92M gas / 108,213 B (about 15.8 GNOT of deposit for a full deploy; use at least 90M gas-wanted for town). BuyGood 11.0M repeat, 16.0-18.7M when it also settles; Brew with hops 6.8M repeat; farm Settle 8.9M; largest gameplay tx 18.68M. Repeat calls add 0 bytes; a pub's first call of a day adds 24-144 bytes once. SetCrop: 0 grain, 1 hops.

### Update after Task 15 (idle pass and listings, local gnodev, 10 s per game hour)
Deploy: townmath 36.44M gas / 49,890 B; town 86.95M gas / 126,625 B (12.7 GNOT deposit; about 17.7 GNOT for a full deploy). Use at least 100M gas-wanted for town. Prune 17.53M (includes a 24-hour settle) / +112 B; ListGoods 9.7-11.0M / about +2-3 KB per listing record; BuyListing full fill 16.16M / -3050 B (refund); CancelListing 10.60M / -3041 B (refund); SetPrice that rejoins a dormant pub 10.28M / 0. Largest tx 17.5M.

### Villagers realm (v3 Task 16, local gnodev v1.8.0, throwaway keys, helper realm standing in for the town)
Deploy villagers 29.75M gas / 38,883 B (3.89 GNOT; 60M gas-wanted is enough). SetTown 3.73M / 87 B (once only). MintFor 8.5M for the first mint rising to about 15M at 18-20 villagers (gas grows with tree depth); storage per mint about 6.0 KB (about 2.03 KB GRC721 ledger entry + about 3.96 KB villager record) = about 0.6 GNOT deposit per villager, paid by the signer of the tx that mints (the shop buyer once the shop exists). ApplyRound/ApplyDayOff about 6.0-6.3M with 0 bytes on repeats. TransferFrom 7.9M / 33 B; Approve 6.7M / 1,067 B; approved TransferFrom 8.58M / -3,096 B. A full deploy now totals townmath 36.4M + villagers 29.8M + town about 88M gas and about 21.6 GNOT of deposit (townmath 4.99 + villagers 3.89 + town about 12.8).

### Villagers crew (v3 Task 17, local gnodev v1.8.0, throwaway keys, 10 s per game hour)

Real town + villagers (not a helper). Pubs created at game hour 0; settled at hour 30, so both settles are the 24-hour catch-up cap. No-crew settle ran first. Full crew is 3 villagers, none resting (a day off was measured, then that villager was unassigned and assigned again so the rest was cleared). One of the three had one BuyRound.

| call | gas | storage |
|---|---|---|
| deploy townmath | 36.44M | 49,890 B (4.99 GNOT) |
| deploy villagers | 30.85M | 39,796 B (3.98 GNOT) |
| deploy town | 105.77M | 144,998 B (14.50 GNOT) |
| SetTown | 3.90M | 87 B |
| MintVillager (1st / 2nd / 3rd) | 11.35M / 12.03M / 13.02M | 5,050 / 5,932 / 5,932 B |
| AssignVillager (1st / 2nd) | 13.99M / 13.93M | 1,172 / 2,081 B |
| BuyRound | 15.09M | 21 B |
| DayOff | 15.65M | 40 B |
| UnassignVillager | 10.77M | -2,055 B (refund) |
| 24 h Settle, no crew | 17.45M | 130 B |
| 24 h Settle, full crew (3) | 24.31M | 76 B |

- Full deploy deposit is about 23.5 GNOT (townmath 4.99 + villagers 3.98 + town 14.50). Town needs at least 120M gas-wanted (105.8M used). The 25M gameplay guard still holds: the full-crew 24 h settle is 24.31M, about 0.69M under the line. That is the new largest gameplay tx.
- Crew adds about 6.86M gas to a 24 h settle versus the same settle with an empty crew.
- A second large `addpkg` from the same account failed CheckTx with "signature verification failed" on this gnodev. A bank send and a tiny second package did not. Each package was deployed by its own throwaway key at sequence 0. Not an Onyx measurement.

### Shop, seasons and the farm board (Task 18, local gnodev v1.8.0, throwaway keys, 10 s per game hour)

Measured on a local gnodev started from an empty workspace, so `addpkg` was a real deploy (a workspace that already contains the packages refuses addpkg with "package already exists"). One throwaway key per package, sequence 0. No public network. The 24 h settle is a pub with a full crew of 3, none resting, one of whom had bought one round. The clock ran from game hour 14 to game hour 36 at 10 seconds per game hour, so the settle is the 24-hour catch-up cap. An earlier settle in the same session was discarded: a query parser read the `64` inside `int64` as the hour and settled a short window (8.41M gas). That figure is not the measurement.

| call | gas | storage |
|---|---|---|
| deploy townmath | 36.30M | 44,805 B (4.48 GNOT) |
| deploy villagers | 30.41M | 36,599 B (3.66 GNOT) |
| deploy town | 126.78M | 167,885 B (16.79 GNOT) |
| SetTown | 3.84M | 51 B |
| StartSeason | 12.04M | 48 B |
| BuyItem neon | 8.16M | 12 B |
| BuyItem pack (mints one villager) | 16.14M | 5,901 B |
| SetTreasury | 5.42M | 70 B |
| WithdrawTreasury | 5.15M | 0 |
| FreezeSeason | 10.19M | 82 B |
| ClaimPrize (rank 1) | 5.91M | 0 |
| 24 h Settle, full crew (3) | 25.15M | 12 B |

- Full deploy deposit is about 24.9 GNOT (townmath 4.48 + villagers 3.66 + town 16.79). Town needs at least 150M gas-wanted (126.78M used). The previous 120M figure is no longer enough.
- The 25M gameplay guard does not hold. The full-crew 24 h settle used 25,153,644 gas, about 0.15M over 25M, and about 0.84M above the Task 17 measurement of 24.31M. It is the largest gameplay tx. A caller must set gas-wanted to at least 26M for that settle.
- Shop sales and prize claims are smaller: neon 8.16M, a pack 16.14M (it mints a villager and pays that storage), withdraw 5.15M, freeze 10.19M, claim 5.91M.
- Same chain, not the watch item: MintVillager 11.42M / 12.09M / 13.09M (4,944 / 5,826 / 5,826 B); AssignVillager 20.49M then 13.96M / 14.50M; BuyRound 15.09M. The first assign is heavier than Task 17's 13.99M on this build.

### Full-crew settle after ScoreGen is set on create (Task 18 fix, local gnodev v1.8.0, throwaway keys, 10 s per game hour)

CreateTavern and CreateFarm now store the live season generation. Measured on a fresh local gnodev (empty workspace, one throwaway key per package, no public network). Order: SetTown, SetSecondsPerGameHour(10), StartSeason, then CreateTavern. A qeval right after create showed SeasonGen 1 and the new pub's ScoreGen 1. Full crew of 3, none resting (CrewRestUntil was 0, 0, 0; no day off was given). One BuyRound. The clock ran from game hour 0 to game hour 24, so the settle credits 24 hours, the catch-up cap.

| call | gas | storage |
|---|---|---|
| deploy townmath | 36.30M | 44,805 B (4.48 GNOT) |
| deploy villagers | 30.41M | 36,599 B (3.66 GNOT) |
| deploy town | 127.38M | 168,517 B (16.85 GNOT) |
| 24 h Settle, full crew (3) | 25.08M | 100 B |

- The full-crew 24 h settle used 25,083,128 gas. That is 83,128 over the 25M guard, and 70,516 under the Task 18 measurement of 25,153,644. It is still the largest gameplay tx.
- The same settle was measured twice. The second deploy also skips ensureSeasonScore field writes when those fields are already zero (ScoreGen is still set). Gas used was 25,083,128 again. On this path the new pub already matches the live generation, so that function returns before any field write and the skip does not change the settle.
- The 25M gameplay guard still does not hold. Recommend the controller raise it to 27M (this measurement plus headroom), the same kind of ruling as the Task 13 raise from 9M to 25M. Town deploy used 127.38M gas; 150M gas-wanted still covers it.

## Browser signing spike U0 (throwaway, `spikes/web-signing/`)

Run 2026-11-26 on a local gnodev chain (chain id `dev`, throwaway keys generated in the script, current realms deployed with `gnokey addpkg` from throwaway keys). Read-only checks against the public Onyx RPC. No owner keys, no transactions on Onyx.

**Libraries.** `@gnolang/tm2-js-client@3.3.0`, `@gnolang/gno-js-client@3.1.0`, `shamir-secret-sharing@0.0.4`, `@scure/bip39@2.4.0`, `buffer@6` (all pinned; `npm audit` found 0 vulnerabilities). Vite 8 bundle: 395 kB, 121 kB gzip, includes wallet, provider, Shamir and the word list.

**What works (real output):**
- A random 32-byte key splits 2 of 3 into three 33-byte shares (the last byte is a random x coordinate, so a share is 33 bytes). Device+server, server+recovery and device+recovery each rebuild the same key and the same address. A single share is refused by the library ("shares must have at least 2 and at most 255 elements"). A share of a different key combined with a real share gives a different key and address.
- `GnoWallet.fromPrivateKey(rebuilt)` signs and broadcasts `CreateTavern`, `Hire` and `Settle` on the local chain from Node and from headless Chrome (a built bundle served by `vite preview`, strict CSP meta tag with `connect-src` limited to the RPC). From the browser: CreateTavern gasUsed 10,106,723 in 291 ms, a 2-hour Settle 9,866,585.
- The recovery share fits exactly 24 words: 33 bytes = 264 bits = 24 x 11 bits, so each BIP39 word encodes 11 bits with the English list; the round trip passed in the browser. This spike has no checksum word; U1 should add one (a 25th word) or a short check code, and still ask the player to retype 3 words.
- The device share survives an IndexedDB round trip (spike stored it unencrypted; U1 must encrypt it under a password-derived key).
- Reads: `provider.getRenderOutput(path, "")` returns the Render markdown text. `evaluateExpression` (qeval) returns Gno-formatted text, e.g. `(600 int64)` for `GoodPriceCg(0)` and `(&(struct{("g1..." .uverse.address),("SpikePub" string),(12000 int64),...` for `GetTavern(addr)`: no field names, so parsing a struct is positional and brittle. `Top()` returns `(slice[] []...townmath.Entry)` text.
- Failed calls: `broadcast_tx_commit` throws `TM2Error("unknown error: /abci.StringError")` and the realm panic is in `err.log` ("VM panic: town: price must be 200 to 1200 centigold"). Take the text after `VM panic: ` from `err.log`.
- Success result shape: `{check_tx:{GasWanted,GasUsed}, deliver_tx:{GasWanted,GasUsed,Events}, hash, height}`; the storage deposit shows in `deliver_tx.Events`.
- CORS: `https://rpc.onyx.testnets.gno.land:443` returns `access-control-allow-origin: *` on GET and POST and answers the OPTIONS preflight (204, allow headers `content-type`). A page built here read the Onyx block height in headless Chrome (height 1434551). Local gnodev also answers `Access-Control-Allow-Origin: *`. So no proxy is needed for reads or for broadcasts.
- Onyx: network `onyx-1`, gas price 1 ugnot per 1000 gas (re-read via `gnokey query auth/gasprice`).

**Gotchas for the web app:**
- Version 3 of the client changed the API: build providers with `await GnoJSONRPCProvider.create(url)` (not `new`). Use `TransactionEndpoint.BROADCAST_TX_COMMIT` (a string literal fails type checking), `fee = { gas_wanted: bigint, gas_fee: "<n>ugnot" }`, `maxDeposit = new Map([["ugnot", n]])`.
- In a browser the client needs a global `Buffer` (`ReferenceError: Buffer is not defined` in `getStatus` otherwise): add the `buffer` package and set `globalThis.Buffer`. Vite also warns that node `crypto` is externalised in `tm2-js-client`; key generation and signing still worked in Chrome using `globalThis.crypto`.
- `tm2-js-client` 3.3.0 declares a `session_addr` field on transaction signatures ("session account address, empty for master-key signatures"). Not tested here and not known to exist in the chain version Onyx runs (v1.8.0 based); do not rely on it.
- Deploy numbers moved again with the Task 19 Render pages: the town realm now costs **144.7M gas and 205,386 bytes (20.54 GNOT)** to deploy locally (townmath 36.44M / 49,890 B, villagers 30.85M / 39,796 B), so a full deploy locks about **29.5 GNOT** and the town `-gas-wanted` must be at least **200M** (144.7M used; the previous 150M floor leaves only 5M of room).
- The workspace loader of `gnodev local` could not load the repo (type check failed on the realm test packages) and also failed on the copied deploy tree used as a workspace; `gnokey addpkg` per package from separate throwaway keys worked.

**Not verified:** a real transaction on Onyx (nothing is deployed there); Adena is not involved in this design; Chrome only (no Safari or Firefox); a 24-hour full-crew Settle from the browser (the 27M gas-wanted was only used for an empty 2-hour settle); whether a long-lived browser tab keeps sequence numbers correct after a failed transaction (U1 must handle it).

**Decision for the controller (resolved):** owner approved read-only JSON via `Render("api/...")`. Contract: `docs/api/render-json.md`. U1 should use `getRenderOutput(pkg, "api/...")` / `vm/qrender` instead of parsing qeval structs.

### Render JSON routes (owner-approved, local gnodev v1.8.0, throwaway keys, 10 s per game hour)

Measured 2026-11-26 after adding `render_api.gno` (read-only; no settle/crew/shop changes). Empty workspace, one throwaway key per package, `scripts/setns.sh`, no public network. Full crew of 3, one BuyRound, clock to hour ≥24, then Settle (catch-up cap).

| call | gas | storage |
| --- | --- | --- |
| deploy townmath | 36.44M | 49,890 B (4.99 GNOT) |
| deploy villagers | 30.85M | 39,796 B (3.98 GNOT) |
| deploy town | **163.91M** | **218,453 B (21.85 GNOT)** |
| 24 h Settle, full crew (3) | **25.77M** | 100 B |

- Town deploy used 163,906,300 gas / 218,453 bytes. Still under 200M used (was 144.7M / 205,386 B after Task 19). Full deploy deposit ≈ 30.8 GNOT. Keep town `-gas-wanted` at least **200M**.
- Full-crew 24 h Settle used 25,765,250 gas (was 25.08M after Task 18 ScoreGen fix). Still under the **27M** gameplay guard by about 1.23M. Largest gameplay tx unchanged in kind.
- `gnokey query vm/qrender` returned valid JSON for `api/town`, `api/tavern/<addr>`, `api/villager/1`, `api/villagers/0/10`, `api/crew/<addr>`, `api/listings/0/10`, `api/top`, `api/topfarms`, `api/season`, and `{"error":"..."}` for unknown paths. (A first season helper briefly emitted double braces; fixed before commit; covered by `TestAPIListingsTopSeason`.)
- Raw log: `.superpowers/sdd/2026-11-23-tavern-town-realms/json-api-gas.txt` (local only).

**Controller note:** town deploy gas rose ~19M and storage ~13 KB from the JSON helpers. Still under 200M used. Settle rose ~0.68M vs 25.08M baseline; still under 27M. No settle logic was changed — the bump is packaging/code-size overhead on the same call path.

## Task 20 deploy scripts + local rehearsal (2026-11-26)

Scripts and runbook only; **no Onyx signing**. Full sequence rehearsed on `gnodev local -no-web -no-watch -chain-id dev` with throwaway keys in a scratch keybase under `/tmp` (agent-store symlink). `scripts/setns.sh <throwaway> v1`, then `scripts/deploy/*` and `scripts/smoke/*` with `CHAINID=dev`.

### Deploy (single owner-like key, wait between broadcasts)

| step | gas used | storage | deposit |
| --- | --- | --- | --- |
| townmath | 36,444,422 | 49,890 B | 4.989 GNOT |
| villagersv1 | 30,846,708 | 39,796 B | 3.980 GNOT |
| townv1 | 163,982,539 | 218,453 B | 21.845 GNOT |
| townexamplev1 | 12,902,258 | 3,239 B | 0.324 GNOT |
| SetTown | 3,900,668 | 87 B | — |

Full deploy deposit ≈ **31.14 GNOT** (matches the ~31 GNOT budget). Town `-gas-wanted` 250M is fine (used ~164M). townexample 40M is fine (used ~12.9M).

Postcheck: `Admin()` of town and villagers = deployer; `GetTown()` = exact town path; `Render("")` markdown; `Render("api/town")` JSON; townexample Render shows the four prices.

### Smoke (separate throwaway key, 5 GNOT premine)

| step | gas used | storage delta | note |
| --- | --- | --- | --- |
| CreateTavern | 9,973,065 | 4,608 | ok |
| SetPrice | 11,619,710 | 48 | ok |
| Hire | 11,112,446 | 6 | ok |
| Settle (27M wanted) | 8,917,653 | 0/? | empty-crew same-hour; not a 24 h full-crew measure |
| BuyGood grain×1 | 12,190,387 | 24 | ok |
| SetPrice(1) fail | 5,229,471 | — | panic: `town: price must be 200 to 1200 centigold` |
| MsgRun CreateTavern | 8,531,863 | — | refused: `town: CreateTavern must be a direct user call` |
| Render api | 0 | 0 | queries only |
| BuyItem neon simulate | 8,641,758 | 12 | simulate only, no spend |

### Surprises / quirks (local)

1. **`-simulate` is a `maketx` flag**, not a global `gnokey` flag. Put it after `maketx addpkg|call|run`.
2. After a successful broadcast, a later **`-simulate only`** from the same account for another large addpkg often fails CheckTx with **`signature verification failed; verify correct account, sequence, and chain-id`**. The matching **`-simulate skip` broadcast still succeeded** on the same local chain. Not an Onyx measurement — on Onyx still wait + re-query sequence; if the exact error appears on Onyx, stop and report it.
3. **`gnokey maketx run` must be given a `.gno` file**, not a directory: a dir hits `expected user package path for "MPUserProd" but got ""` in v1.8.0.
4. **`scripts/setns.sh` must alias** rewritten realm imports (`town "gno.land/r/<ns>/townv1"`). A bare path import resolves to package name `townv1`, so `town.GoodAle` fails typecheck (`undefined: town`). Fixed in setns; without the alias townexample cannot deploy.
5. Single-key full deploy **worked** in this rehearsal when broadcasts used `-simulate skip` and short waits; the older “one key per package” workaround remains valid if a second large addpkg broadcast itself fails with the signature error.

### Not run

- Any `gnokey` against Onyx / public RPC that signs (even `-simulate only` with the owner key).
- Adena.
- Account-server funder funding on Onyx (see `server/README.md`).
- Full-crew 24 h Settle in this smoke (same-hour empty crew only); prior full-crew number remains 25.77M under the 27M guard.

Runbook: `docs/deploy/RUNBOOK.md`. Driver: `bash scripts/rehearse-local.sh`.
