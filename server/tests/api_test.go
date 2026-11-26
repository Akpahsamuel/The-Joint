package tests

import (
	"net/http"
	"os"
	"strings"
	"testing"
	"time"
)

func TestHealthz(t *testing.T) {
	e := newTestEnv(t)
	code, out := e.do(http.MethodGet, "/healthz", nil)
	if code != 200 || out["status"] != "ok" {
		t.Fatalf("got %d %v", code, out)
	}
}

func TestSignupLoginHappyPath(t *testing.T) {
	e := newTestEnv(t)
	addr := randomAddress(t)
	share := randomShareB64()
	code, out := e.do(http.MethodPost, "/signup", signupBody(e, "kira_one", "password123", addr, share))
	if code != 200 || out["ok"] != true {
		t.Fatalf("signup: %d %v", code, out)
	}
	code, out = e.do(http.MethodGet, "/handle/kira_one", nil)
	if code != 200 || out["available"] != false {
		t.Fatalf("handle after signup: %v", out)
	}
	code, out = e.do(http.MethodPost, "/login", map[string]string{"handle": "kira_one", "password": "password123"})
	if code != 200 {
		t.Fatalf("login: %d %v", code, out)
	}
	if out["address"] != addr {
		t.Fatalf("address %v", out["address"])
	}
	if out["serverShare"] != share {
		t.Fatalf("share mismatch")
	}
	code, out = e.do(http.MethodGet, "/drip-status/"+addr, nil)
	if code != 200 || out["funded"] != true {
		t.Fatalf("drip-status: %v", out)
	}
	if int64(out["balanceUgnot"].(float64)) != e.cfg.DripUgnot {
		t.Fatalf("balance %v", out["balanceUgnot"])
	}
}

func TestDuplicateHandleAndAddress(t *testing.T) {
	e := newTestEnv(t)
	addr1 := randomAddress(t)
	addr2 := randomAddress(t)
	share := randomShareB64()
	code, _ := e.do(http.MethodPost, "/signup", signupBody(e, "same_handle", "password123", addr1, share))
	if code != 200 {
		t.Fatal(code)
	}
	code, out := e.do(http.MethodPost, "/signup", signupBody(e, "same_handle", "password123", addr2, randomShareB64()))
	if code != 409 || out["error"] != "handle taken" {
		t.Fatalf("dup handle: %d %v", code, out)
	}
	code, out = e.do(http.MethodPost, "/signup", signupBody(e, "other_handle", "password123", addr1, randomShareB64()))
	if code != 409 || out["error"] != "address taken" {
		t.Fatalf("dup addr: %d %v", code, out)
	}
}

func TestBadHandle(t *testing.T) {
	e := newTestEnv(t)
	addr := randomAddress(t)
	for _, h := range []string{"ab", "has-dash", "way_too_long_handle_name_xx", "Upper Case"} {
		code, out := e.do(http.MethodPost, "/signup", signupBody(e, h, "password123", addr, randomShareB64()))
		if code != 400 || out["error"] != "bad handle" {
			t.Fatalf("handle %q: %d %v", h, code, out)
		}
	}
	// Mixed case is accepted and stored lower-cased.
	code, out := e.do(http.MethodPost, "/signup", signupBody(e, "MixedCase_ok", "password123", addr, randomShareB64()))
	if code != 200 {
		t.Fatalf("mixed case: %d %v", code, out)
	}
	code, out = e.do(http.MethodGet, "/handle/mixedcase_ok", nil)
	if code != 200 || out["available"] != false {
		t.Fatalf("lowered handle: %v", out)
	}
	code, out = e.do(http.MethodGet, "/handle/ab", nil)
	if code != 200 || out["available"] != false {
		t.Fatalf("short handle available: %v", out)
	}
}

func TestWrongPassword(t *testing.T) {
	e := newTestEnv(t)
	addr := randomAddress(t)
	_, _ = e.do(http.MethodPost, "/signup", signupBody(e, "pw_user", "password123", addr, randomShareB64()))
	code, out := e.do(http.MethodPost, "/login", map[string]string{"handle": "pw_user", "password": "wrong-password"})
	if code != 401 || out["error"] != "invalid handle or password" {
		t.Fatalf("wrong pw: %d %v", code, out)
	}
	code, out = e.do(http.MethodPost, "/login", map[string]string{"handle": "missing_user", "password": "password123"})
	if code != 401 || out["error"] != "invalid handle or password" {
		t.Fatalf("missing: %d %v", code, out)
	}
}

func TestLoginLockout(t *testing.T) {
	e := newTestEnv(t)
	addr := randomAddress(t)
	_, _ = e.do(http.MethodPost, "/signup", signupBody(e, "lock_user", "password123", addr, randomShareB64()))
	for i := 0; i < 3; i++ {
		_, _ = e.do(http.MethodPost, "/login", map[string]string{"handle": "lock_user", "password": "nope"})
	}
	code, out := e.do(http.MethodPost, "/login", map[string]string{"handle": "lock_user", "password": "password123"})
	if code != 429 {
		t.Fatalf("expected lockout, got %d %v", code, out)
	}
	time.Sleep(e.cfg.LoginLockoutBase * 3)
	code, out = e.do(http.MethodPost, "/login", map[string]string{"handle": "lock_user", "password": "password123"})
	if code != 200 {
		t.Fatalf("after lockout: %d %v", code, out)
	}
}

func TestPOWRequiredAndReplay(t *testing.T) {
	e := newTestEnv(t)
	addr := randomAddress(t)
	body := map[string]any{
		"handle": "pow_user", "password": "password123", "address": addr,
		"serverShare": randomShareB64(),
	}
	code, out := e.do(http.MethodPost, "/signup", body)
	if code != 400 || out["error"] != "pow required" {
		t.Fatalf("no pow: %d %v", code, out)
	}
	ch, nonce := e.powSolve()
	body["pow"] = map[string]string{"challenge": ch, "nonce": nonce}
	code, out = e.do(http.MethodPost, "/signup", body)
	if code != 200 {
		t.Fatalf("first: %d %v", code, out)
	}
	addr2 := randomAddress(t)
	body2 := map[string]any{
		"handle": "pow_user2", "password": "password123", "address": addr2,
		"serverShare": randomShareB64(),
		"pow":         map[string]string{"challenge": ch, "nonce": nonce},
	}
	code, out = e.do(http.MethodPost, "/signup", body2)
	if code != 400 || out["error"] != "bad pow" {
		t.Fatalf("replay: %d %v", code, out)
	}
}

func TestExpiredPOW(t *testing.T) {
	e := newTestEnv(t)
	e.cfg.POWTTL = 1 * time.Millisecond
	// rebuild server with short TTL
	e.server = rebuildWithTTL(e, 1*time.Millisecond)
	ch, nonce := e.powSolve()
	time.Sleep(5 * time.Millisecond)
	addr := randomAddress(t)
	code, out := e.do(http.MethodPost, "/signup", map[string]any{
		"handle": "exp_user", "password": "password123", "address": addr,
		"serverShare": randomShareB64(),
		"pow":         map[string]string{"challenge": ch, "nonce": nonce},
	})
	if code != 400 || out["error"] != "bad pow" {
		t.Fatalf("expired: %d %v", code, out)
	}
}

func TestSignupIPCap(t *testing.T) {
	e := newTestEnv(t)
	e.cfg.SignupsPerIPPerDay = 2
	e.server = rebuildWithTTL(e, e.cfg.POWTTL)
	handles := []string{"ipuser_a", "ipuser_b"}
	for i, h := range handles {
		code, out := e.doIP(http.MethodPost, "/signup", "198.51.100.7", signupBody(e, h, "password123", randomAddress(t), randomShareB64()))
		if code != 200 {
			t.Fatalf("signup %d: %d %v", i, code, out)
		}
	}
	code, out := e.doIP(http.MethodPost, "/signup", "198.51.100.7", signupBody(e, "ipuserz", "password123", randomAddress(t), randomShareB64()))
	if code != 429 {
		t.Fatalf("ip cap: %d %v", code, out)
	}
}

func TestDailyCap(t *testing.T) {
	e := newTestEnv(t)
	e.cfg.DripDailyCapUgnot = 1_500_000
	e.server = rebuildWithTTL(e, e.cfg.POWTTL)
	code, _ := e.do(http.MethodPost, "/signup", signupBody(e, "day1", "password123", randomAddress(t), randomShareB64()))
	if code != 200 {
		t.Fatal(code)
	}
	code, out := e.do(http.MethodPost, "/signup", signupBody(e, "day2", "password123", randomAddress(t), randomShareB64()))
	if code != 503 || !strings.Contains(out["error"].(string), "daily drip cap") {
		t.Fatalf("daily: %d %v", code, out)
	}
}

func TestFunderBelowFloor(t *testing.T) {
	e := newTestEnv(t)
	e.drip.funderBal = 1_000
	code, out := e.do(http.MethodPost, "/signup", signupBody(e, "floor_user", "password123", randomAddress(t), randomShareB64()))
	if code != 503 || !strings.Contains(out["error"].(string), "below floor") {
		t.Fatalf("floor: %d %v", code, out)
	}
}

func TestShareNotInSQLitePlaintext(t *testing.T) {
	e := newTestEnv(t)
	share := randomShareB64()
	addr := randomAddress(t)
	code, _ := e.do(http.MethodPost, "/signup", signupBody(e, "enc_user", "password123", addr, share))
	if code != 200 {
		t.Fatal(code)
	}
	raw, err := os.ReadFile(e.dbPath)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(raw), share) {
		t.Fatal("plaintext share found in sqlite file")
	}
	ciphers, err := e.store.DumpShareCiphertexts()
	if err != nil || len(ciphers) != 1 {
		t.Fatalf("ciphers: %v %v", ciphers, err)
	}
	if ciphers[0] == share {
		t.Fatal("stored ciphertext equals plaintext share")
	}
}

func TestLogsContainNoSecrets(t *testing.T) {
	e := newTestEnv(t)
	share := randomShareB64()
	pw := "super-secret-password-xyz"
	addr := randomAddress(t)
	_, _ = e.do(http.MethodPost, "/signup", signupBody(e, "log_user", pw, addr, share))
	_, _ = e.do(http.MethodPost, "/login", map[string]string{"handle": "log_user", "password": pw})
	logs := e.logBuf.String()
	for _, secret := range []string{pw, share, string(e.cfg.MasterKey), masterKeyHex(e.cfg.MasterKey)} {
		if secret != "" && strings.Contains(logs, secret) {
			t.Fatalf("secret leaked in logs")
		}
	}
}
