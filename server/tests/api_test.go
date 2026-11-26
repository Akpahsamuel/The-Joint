package tests

import (
	"encoding/hex"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"taverntown/server/internal/store"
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
	key := randomKeyBlobB64()
	code, out := e.do(http.MethodPost, "/signup", signupBody(e, "kira_one", "password1234", addr, key))
	if code != 200 || out["ok"] != true {
		t.Fatalf("signup: %d %v", code, out)
	}
	if out["session"] == nil || out["session"] == "" {
		t.Fatal("missing session")
	}
	code, out = e.do(http.MethodGet, "/handle/kira_one", nil)
	if code != 200 || out["available"] != false {
		t.Fatalf("handle after signup: %v", out)
	}
	code, out = e.do(http.MethodPost, "/login", map[string]string{"handle": "kira_one", "password": "password1234"})
	if code != 200 {
		t.Fatalf("login: %d %v", code, out)
	}
	if out["address"] != addr {
		t.Fatalf("address %v", out["address"])
	}
	if out["keyBlob"] != key {
		t.Fatalf("keyBlob mismatch")
	}
	if out["session"] == nil {
		t.Fatal("login session")
	}
	code, out = e.do(http.MethodGet, "/drip-status/"+addr, nil)
	if code != 200 || out["funded"] != true {
		t.Fatalf("drip-status: %v", out)
	}
}

func TestLoginByEmail(t *testing.T) {
	e := newTestEnv(t)
	addr := randomAddress(t)
	key := randomKeyBlobB64()
	code, _ := e.do(http.MethodPost, "/signup", signupBodyEmail(e, "mail_user", "player@example.com", "password1234", addr, key))
	if code != 200 {
		t.Fatal(code)
	}
	code, out := e.do(http.MethodPost, "/login", map[string]string{"email": "player@example.com", "password": "password1234"})
	if code != 200 || out["handle"] != "mail_user" || out["keyBlob"] != key {
		t.Fatalf("email login: %d %v", code, out)
	}
}

func TestPasswordMinLength(t *testing.T) {
	e := newTestEnv(t)
	code, out := e.do(http.MethodPost, "/signup", signupBody(e, "short_pw", "short", randomAddress(t), randomKeyBlobB64()))
	if code != 400 || out["error"] != "bad password" {
		t.Fatalf("short pw: %d %v", code, out)
	}
}

func TestDuplicateHandleAndAddress(t *testing.T) {
	e := newTestEnv(t)
	addr1 := randomAddress(t)
	addr2 := randomAddress(t)
	key := randomKeyBlobB64()
	code, _ := e.do(http.MethodPost, "/signup", signupBody(e, "same_handle", "password1234", addr1, key))
	if code != 200 {
		t.Fatal(code)
	}
	code, out := e.do(http.MethodPost, "/signup", signupBody(e, "same_handle", "password1234", addr2, randomKeyBlobB64()))
	if code != 409 || out["error"] != "handle taken" {
		t.Fatalf("dup handle: %d %v", code, out)
	}
	code, out = e.do(http.MethodPost, "/signup", signupBody(e, "other_handle", "password1234", addr1, randomKeyBlobB64()))
	if code != 409 || out["error"] != "address taken" {
		t.Fatalf("dup addr: %d %v", code, out)
	}
}

func TestBadHandle(t *testing.T) {
	e := newTestEnv(t)
	addr := randomAddress(t)
	for _, h := range []string{"ab", "has-dash", "way_too_long_handle_name_xx"} {
		code, out := e.do(http.MethodPost, "/signup", signupBody(e, h, "password1234", addr, randomKeyBlobB64()))
		if code != 400 || out["error"] != "bad handle" {
			t.Fatalf("handle %q: %d %v", h, code, out)
		}
	}
	code, out := e.do(http.MethodPost, "/signup", signupBody(e, "MixedCase_ok", "password1234", addr, randomKeyBlobB64()))
	if code != 200 {
		t.Fatalf("mixed case: %d %v", code, out)
	}
	code, out = e.do(http.MethodGet, "/handle/mixedcase_ok", nil)
	if code != 200 || out["available"] != false {
		t.Fatalf("lowered handle: %v", out)
	}
}

func TestWrongPassword(t *testing.T) {
	e := newTestEnv(t)
	addr := randomAddress(t)
	_, _ = e.do(http.MethodPost, "/signup", signupBody(e, "pw_user", "password1234", addr, randomKeyBlobB64()))
	code, out := e.do(http.MethodPost, "/login", map[string]string{"handle": "pw_user", "password": "wrong-password"})
	if code != 401 || out["error"] != "invalid credentials" {
		t.Fatalf("wrong pw: %d %v", code, out)
	}
	code, out = e.do(http.MethodPost, "/login", map[string]string{"handle": "missing_user", "password": "password1234"})
	if code != 401 || out["error"] != "invalid credentials" {
		t.Fatalf("missing: %d %v", code, out)
	}
}

func TestLoginLockout(t *testing.T) {
	e := newTestEnv(t)
	addr := randomAddress(t)
	_, _ = e.do(http.MethodPost, "/signup", signupBody(e, "lock_user", "password1234", addr, randomKeyBlobB64()))
	for i := 0; i < 3; i++ {
		_, _ = e.do(http.MethodPost, "/login", map[string]string{"handle": "lock_user", "password": "nope"})
	}
	code, out := e.do(http.MethodPost, "/login", map[string]string{"handle": "lock_user", "password": "password1234"})
	if code != 429 {
		t.Fatalf("expected lockout, got %d %v", code, out)
	}
	time.Sleep(e.cfg.LoginLockoutBase * 3)
	code, out = e.do(http.MethodPost, "/login", map[string]string{"handle": "lock_user", "password": "password1234"})
	if code != 200 {
		t.Fatalf("after lockout: %d %v", code, out)
	}
}

func TestPOWRequiredAndReplay(t *testing.T) {
	e := newTestEnv(t)
	addr := randomAddress(t)
	body := map[string]any{
		"handle": "pow_user", "password": "password1234", "address": addr,
		"keyBlob": randomKeyBlobB64(),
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
		"handle": "pow_user2", "password": "password1234", "address": addr2,
		"keyBlob": randomKeyBlobB64(),
		"pow":     map[string]string{"challenge": ch, "nonce": nonce},
	}
	code, out = e.do(http.MethodPost, "/signup", body2)
	if code != 400 || out["error"] != "bad pow" {
		t.Fatalf("replay: %d %v", code, out)
	}
}

func TestExpiredPOW(t *testing.T) {
	e := newTestEnv(t)
	e.cfg.POWTTL = 1 * time.Millisecond
	e.rebuild()
	ch, nonce := e.powSolve()
	time.Sleep(5 * time.Millisecond)
	addr := randomAddress(t)
	code, out := e.do(http.MethodPost, "/signup", map[string]any{
		"handle": "exp_user", "password": "password1234", "address": addr,
		"keyBlob": randomKeyBlobB64(),
		"pow":     map[string]string{"challenge": ch, "nonce": nonce},
	})
	if code != 400 || out["error"] != "bad pow" {
		t.Fatalf("expired: %d %v", code, out)
	}
}

func TestSignupIPCap(t *testing.T) {
	e := newTestEnv(t)
	e.cfg.SignupsPerIPPerDay = 2
	e.rebuild()
	handles := []string{"ipuser_a", "ipuser_b"}
	for i, h := range handles {
		code, out := e.doIP(http.MethodPost, "/signup", "198.51.100.7", signupBody(e, h, "password1234", randomAddress(t), randomKeyBlobB64()))
		if code != 200 {
			t.Fatalf("signup %d: %d %v", i, code, out)
		}
	}
	code, out := e.doIP(http.MethodPost, "/signup", "198.51.100.7", signupBody(e, "ipuserz", "password1234", randomAddress(t), randomKeyBlobB64()))
	if code != 429 {
		t.Fatalf("ip cap: %d %v", code, out)
	}
}

func TestDailyCap(t *testing.T) {
	e := newTestEnv(t)
	e.cfg.DripDailyCapUgnot = 1_500_000
	e.rebuild()
	code, _ := e.do(http.MethodPost, "/signup", signupBody(e, "day1", "password1234", randomAddress(t), randomKeyBlobB64()))
	if code != 200 {
		t.Fatal(code)
	}
	code, out := e.do(http.MethodPost, "/signup", signupBody(e, "day2", "password1234", randomAddress(t), randomKeyBlobB64()))
	if code != 503 || !strings.Contains(out["error"].(string), "daily drip cap") {
		t.Fatalf("daily: %d %v", code, out)
	}
}

func TestFunderBelowFloor(t *testing.T) {
	e := newTestEnv(t)
	e.drip.funderBal = 1_000
	code, out := e.do(http.MethodPost, "/signup", signupBody(e, "floor_user", "password1234", randomAddress(t), randomKeyBlobB64()))
	if code != 503 || !strings.Contains(out["error"].(string), "below floor") {
		t.Fatalf("floor: %d %v", code, out)
	}
}

func TestKeyBlobNotInSQLitePlaintext(t *testing.T) {
	e := newTestEnv(t)
	key := randomKeyBlobB64()
	addr := randomAddress(t)
	code, _ := e.do(http.MethodPost, "/signup", signupBody(e, "enc_user", "password1234", addr, key))
	if code != 200 {
		t.Fatal(code)
	}
	raw, err := os.ReadFile(e.dbPath)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(raw), key) {
		t.Fatal("plaintext keyBlob found in sqlite file")
	}
	ciphers, err := e.store.DumpKeyBlobCiphertexts()
	if err != nil || len(ciphers) != 1 {
		t.Fatalf("ciphers: %v %v", ciphers, err)
	}
	if ciphers[0] == key {
		t.Fatal("stored ciphertext equals plaintext keyBlob")
	}
}

func TestLogsContainNoSecrets(t *testing.T) {
	e := newTestEnv(t)
	key := randomKeyBlobB64()
	pw := "super-secret-password-xyz"
	addr := randomAddress(t)
	_, _ = e.do(http.MethodPost, "/signup", signupBodyEmail(e, "log_user", "secret@example.com", pw, addr, key))
	_, _ = e.do(http.MethodPost, "/login", map[string]string{"handle": "log_user", "password": pw})
	logs := e.logBuf.String()
	for _, secret := range []string{pw, key, "secret@example.com", string(e.cfg.MasterKey), masterKeyHex(e.cfg.MasterKey)} {
		if secret != "" && strings.Contains(logs, secret) {
			t.Fatalf("secret leaked in logs: %q", secret)
		}
	}
}

func TestSessionMeAndLogout(t *testing.T) {
	e := newTestEnv(t)
	addr := randomAddress(t)
	rr := e.doRaw(http.MethodPost, "/signup", signupBody(e, "sess_user", "password1234", addr, randomKeyBlobB64()), nil)
	if rr.Code != 200 {
		t.Fatal(rr.Code)
	}
	var cookies []*http.Cookie
	for _, c := range rr.Result().Cookies() {
		if c.Name == "tt_session" {
			cookies = append(cookies, c)
		}
	}
	if len(cookies) == 0 {
		t.Fatal("no session cookie")
	}
	code, out := e.doFull(http.MethodGet, "/me", nil, cookies, "")
	if code != 200 || out["handle"] != "sess_user" {
		t.Fatalf("me: %d %v", code, out)
	}
	code, _ = e.doFull(http.MethodPost, "/logout", map[string]any{}, cookies, "")
	if code != 200 {
		t.Fatal(code)
	}
	code, out = e.doFull(http.MethodGet, "/me", nil, cookies, "")
	if code != 401 {
		t.Fatalf("after logout: %d %v", code, out)
	}
}

func TestPasswordResetFlow(t *testing.T) {
	e := newTestEnv(t)
	e.cfg.SMTPHost = "smtp.example"
	e.cfg.SMTPFrom = "noreply@example"
	e.rebuild()
	addr := randomAddress(t)
	key := randomKeyBlobB64()
	code, _ := e.do(http.MethodPost, "/signup", signupBodyEmail(e, "reset_user", "reset@example.com", "password1234", addr, key))
	if code != 200 {
		t.Fatal(code)
	}
	code, out := e.do(http.MethodPost, "/password/reset-request", map[string]string{"email": "reset@example.com"})
	if code != 202 || out["ok"] != true {
		t.Fatalf("reset request: %d %v", code, out)
	}
	if len(e.mail.Messages) != 1 {
		t.Fatalf("mail count %d", len(e.mail.Messages))
	}
	body := e.mail.Messages[0].Body
	idx := strings.Index(body, "token=")
	if idx < 0 {
		t.Fatalf("no token in body")
	}
	token := strings.TrimSpace(body[idx+6:])
	if i := strings.IndexAny(token, " \n\r"); i >= 0 {
		token = token[:i]
	}
	code, out = e.do(http.MethodPost, "/password/reset", map[string]string{"token": token, "newPassword": "newpassword99"})
	if code != 200 {
		t.Fatalf("reset: %d %v", code, out)
	}
	code, out = e.do(http.MethodPost, "/login", map[string]string{"handle": "reset_user", "password": "newpassword99"})
	if code != 200 || out["keyBlob"] != key {
		t.Fatalf("login after reset: %d %v", code, out)
	}
	// single use
	code, out = e.do(http.MethodPost, "/password/reset", map[string]string{"token": token, "newPassword": "anotherpassword1"})
	if code != 400 {
		t.Fatalf("reuse: %d %v", code, out)
	}
}

func TestPasswordResetUnknownEmailSameAnswer(t *testing.T) {
	e := newTestEnv(t)
	e.cfg.SMTPHost = "smtp.example"
	e.cfg.SMTPFrom = "noreply@example"
	e.rebuild()
	code, out := e.do(http.MethodPost, "/password/reset-request", map[string]string{"email": "nobody@example.com"})
	if code != 202 || out["ok"] != true {
		t.Fatalf("unknown: %d %v", code, out)
	}
	if len(e.mail.Messages) != 0 {
		t.Fatal("should not send mail for unknown email")
	}
}

func TestPasswordResetExpiry(t *testing.T) {
	e := newTestEnv(t)
	addr := randomAddress(t)
	code, _ := e.do(http.MethodPost, "/signup", signupBodyEmail(e, "exp_reset", "exp@example.com", "password1234", addr, randomKeyBlobB64()))
	if code != 200 {
		t.Fatal(code)
	}
	acc, err := e.store.GetByHandleOrEmail("exp_reset")
	if err != nil {
		t.Fatal(err)
	}
	raw := make([]byte, 32)
	for i := range raw {
		raw[i] = byte(i + 1)
	}
	token := hex.EncodeToString(raw)
	if err := e.store.PutPasswordReset(store.HashToken(raw), acc.ID, time.Now().Add(-time.Minute)); err != nil {
		t.Fatal(err)
	}
	code, out := e.do(http.MethodPost, "/password/reset", map[string]string{"token": token, "newPassword": "password9999"})
	if code != 400 || out["error"] != "invalid or expired token" {
		t.Fatalf("expired: %d %v", code, out)
	}
}

func TestSessionExpiry(t *testing.T) {
	e := newTestEnv(t)
	e.cfg.SessionTTL = 30 * time.Millisecond
	e.rebuild()
	rr := e.doRaw(http.MethodPost, "/signup", signupBody(e, "ttl_user", "password1234", randomAddress(t), randomKeyBlobB64()), nil)
	if rr.Code != 200 {
		t.Fatal(rr.Code)
	}
	var cookies []*http.Cookie
	for _, c := range rr.Result().Cookies() {
		if c.Name == "tt_session" {
			cookies = append(cookies, c)
		}
	}
	if len(cookies) == 0 {
		t.Fatal("no cookie")
	}
	time.Sleep(80 * time.Millisecond)
	code, out := e.doFull(http.MethodGet, "/me", nil, cookies, "")
	if code != 401 {
		t.Fatalf("expired session: %d %v", code, out)
	}
}
