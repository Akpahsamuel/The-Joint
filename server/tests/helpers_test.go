package tests

import (
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	"taverntown/server/internal/api"
	"taverntown/server/internal/config"
	"taverntown/server/internal/drip"
	"taverntown/server/internal/pow"
	"taverntown/server/internal/store"

	"github.com/gnolang/gno/gno.land/pkg/gnoclient"
	"github.com/gnolang/gno/tm2/pkg/crypto"
	"github.com/gnolang/gno/tm2/pkg/crypto/bip39"
)

type mockDrip struct {
	bal       map[string]int64
	funderBal int64
	floor     int64
	amount    int64
	fail      error
	sent      []string
}

func (m *mockDrip) SendDrip(to string) (string, error) {
	if m.fail != nil {
		return "", m.fail
	}
	if m.funderBal < m.floor {
		return "", drip.ErrBelowFloor
	}
	m.funderBal -= m.amount
	m.bal[to] += m.amount
	m.sent = append(m.sent, to)
	return "MOCKTX", nil
}
func (m *mockDrip) BalanceUgnot(addr string) (int64, error) { return m.bal[addr], nil }
func (m *mockDrip) FunderBalanceUgnot() (int64, error)      { return m.funderBal, nil }

type testEnv struct {
	t      *testing.T
	cfg    config.Config
	store  *store.Store
	drip   *mockDrip
	server *api.Server
	logBuf *bytes.Buffer
	dbPath string
}

func newTestEnv(t *testing.T) *testEnv {
	t.Helper()
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "account.db")
	key := make([]byte, 32)
	_, _ = rand.Read(key)
	st, err := store.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })

	cfg := config.Config{
		Listen:             "127.0.0.1:0",
		AllowedOrigin:      "http://localhost:5173",
		MasterKey:          key,
		DBPath:             dbPath,
		RPCURL:             "http://127.0.0.1:26657",
		ChainID:            "dev",
		DripUgnot:          1_000_000,
		DripFloorUgnot:     5_000_000,
		DripDailyCapUgnot:  100_000_000,
		SignupsPerIPPerDay: 3,
		POWDifficultyBits:  8,
		POWTTL:             5 * time.Minute,
		LoginMaxFailures:   3,
		LoginLockoutBase:   200 * time.Millisecond,
		LoginIPRatePerMin:  30,
	}

	md := &mockDrip{
		bal:       map[string]int64{},
		funderBal: 50_000_000,
		floor:     cfg.DripFloorUgnot,
		amount:    cfg.DripUgnot,
	}
	buf := &bytes.Buffer{}
	log := slog.New(slog.NewTextHandler(buf, &slog.HandlerOptions{Level: slog.LevelDebug}))
	srv := api.New(cfg, st, md, log)
	return &testEnv{t: t, cfg: cfg, store: st, drip: md, server: srv, logBuf: buf, dbPath: dbPath}
}

func (e *testEnv) do(method, path string, body any) (int, map[string]any) {
	e.t.Helper()
	var rdr io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			e.t.Fatal(err)
		}
		rdr = bytes.NewReader(b)
	}
	req := httptest.NewRequest(method, path, rdr)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	req.Header.Set("Origin", e.cfg.AllowedOrigin)
	req.RemoteAddr = "203.0.113.10:12345"
	rr := httptest.NewRecorder()
	e.server.Handler().ServeHTTP(rr, req)
	var out map[string]any
	_ = json.Unmarshal(rr.Body.Bytes(), &out)
	return rr.Code, out
}

func (e *testEnv) doIP(method, path, ip string, body any) (int, map[string]any) {
	e.t.Helper()
	var rdr io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rdr = bytes.NewReader(b)
	}
	req := httptest.NewRequest(method, path, rdr)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	req.Header.Set("Origin", e.cfg.AllowedOrigin)
	req.RemoteAddr = ip + ":12345"
	rr := httptest.NewRecorder()
	e.server.Handler().ServeHTTP(rr, req)
	var out map[string]any
	_ = json.Unmarshal(rr.Body.Bytes(), &out)
	return rr.Code, out
}

func (e *testEnv) powSolve() (challenge, nonce string) {
	e.t.Helper()
	code, out := e.do(http.MethodGet, "/pow", nil)
	if code != 200 {
		e.t.Fatalf("pow: %d %v", code, out)
	}
	challenge, _ = out["challenge"].(string)
	diff := int(out["difficulty"].(float64))
	n, ok := pow.Solve(challenge, diff)
	if !ok {
		e.t.Fatal("could not solve pow")
	}
	return challenge, n
}

func randomShareB64() string {
	b := make([]byte, 33)
	_, _ = rand.Read(b)
	return base64.StdEncoding.EncodeToString(b)
}

func randomAddress(t *testing.T) string {
	t.Helper()
	ent, err := bip39.NewEntropy(128)
	if err != nil {
		t.Fatal(err)
	}
	mnemonic, err := bip39.NewMnemonic(ent)
	if err != nil {
		t.Fatal(err)
	}
	signer, err := gnoclient.SignerFromBip39(mnemonic, "dev", "", 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	info, err := signer.Info()
	if err != nil {
		t.Fatal(err)
	}
	return crypto.AddressToBech32(info.GetAddress())
}

func masterKeyHex(key []byte) string { return hex.EncodeToString(key) }

func signupBody(e *testEnv, handle, password, addr, share string) map[string]any {
	ch, nonce := e.powSolve()
	return map[string]any{
		"handle":      handle,
		"password":    password,
		"address":     addr,
		"serverShare": share,
		"pow":         map[string]string{"challenge": ch, "nonce": nonce},
	}
}

func rebuildWithTTL(e *testEnv, ttl time.Duration) *api.Server {
	e.cfg.POWTTL = ttl
	log := slog.New(slog.NewTextHandler(e.logBuf, &slog.HandlerOptions{Level: slog.LevelDebug}))
	return api.New(e.cfg, e.store, e.drip, log)
}
