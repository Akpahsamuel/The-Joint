package tests

import (
	"net/http"
	"testing"
)

func topupEnv(t *testing.T) (*testEnv, string, []*http.Cookie) {
	t.Helper()
	e := newTestEnv(t)
	e.cfg.TopupBelowUgnot = 100_000
	e.cfg.TopupsPerDay = 2
	e.rebuild()
	addr := randomAddress(t)
	rr := e.doRaw(http.MethodPost, "/signup", signupBody(e, "broke_player", "password1234", addr, randomKeyBlobB64()), nil)
	if rr.Code != 200 {
		t.Fatalf("signup: %d %s", rr.Code, rr.Body.String())
	}
	var cookies []*http.Cookie
	for _, c := range rr.Result().Cookies() {
		if c.Name == "tt_session" {
			cookies = append(cookies, c)
		}
	}
	return e, addr, cookies
}

func TestTopupNeedsSignIn(t *testing.T) {
	e, _, _ := topupEnv(t)
	code, _ := e.do(http.MethodPost, "/topup", map[string]any{})
	if code != 401 {
		t.Fatalf("want 401, got %d", code)
	}
}

func TestTopupSkipsAWalletThatCanPay(t *testing.T) {
	e, addr, cookies := topupEnv(t)
	sent := len(e.drip.sent)
	code, out := e.doFull(http.MethodPost, "/topup", map[string]any{}, cookies, "")
	if code != 200 || out["toppedUp"] != false {
		t.Fatalf("got %d %v", code, out)
	}
	if len(e.drip.sent) != sent || e.drip.bal[addr] != 1_000_000 {
		t.Fatalf("no send expected; sent=%v bal=%d", e.drip.sent, e.drip.bal[addr])
	}
}

func TestTopupRefillsABrokeWalletUpToTheDailyLimit(t *testing.T) {
	e, addr, cookies := topupEnv(t)
	for i := 1; i <= 2; i++ {
		e.drip.bal[addr] = 25_100 // spent on fees
		code, out := e.doFull(http.MethodPost, "/topup", map[string]any{}, cookies, "")
		if code != 200 || out["toppedUp"] != true || out["balanceUgnot"] != float64(1_025_100) {
			t.Fatalf("top-up %d: %d %v", i, code, out)
		}
	}
	e.drip.bal[addr] = 25_100
	code, out := e.doFull(http.MethodPost, "/topup", map[string]any{}, cookies, "")
	if code != 429 || out["error"] != "top-up limit for today reached" {
		t.Fatalf("third top-up: %d %v", code, out)
	}
}

func TestTopupStopsAtTheFunderFloor(t *testing.T) {
	e, addr, cookies := topupEnv(t)
	e.drip.bal[addr] = 0
	e.drip.funderBal = 4_000_000
	code, out := e.doFull(http.MethodPost, "/topup", map[string]any{}, cookies, "")
	if code != 503 || out["error"] != "drip paused: funder below floor" {
		t.Fatalf("got %d %v", code, out)
	}
}
