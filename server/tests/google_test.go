package tests

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"thejoint/server/internal/googleoidc"
	"thejoint/server/internal/store"
)

func googleEnv(t *testing.T) (*testEnv, *fakeOIDC) {
	t.Helper()
	e := newTestEnv(t)
	clientID := "test-client"
	secret := "test-secret"
	fake := newFakeOIDC(t, clientID, secret)
	e.cfg.GoogleClientID = clientID
	e.cfg.GoogleClientSecret = secret
	e.cfg.GoogleRedirectURL = "http://localhost:8080/auth/google/callback"
	e.cfg.GoogleAuthURL = fake.AuthURL()
	e.cfg.GoogleTokenURL = fake.TokenURL()
	e.cfg.GoogleJWKSURL = fake.JWKSURL()
	e.cfg.GoogleIssuer = fake.Issuer()
	e.rebuild()
	e.server.SetGoogleClient(googleoidc.New(googleoidc.Config{
		ClientID:     clientID,
		ClientSecret: secret,
		RedirectURL:  e.cfg.GoogleRedirectURL,
		AuthURL:      fake.AuthURL(),
		TokenURL:     fake.TokenURL(),
		JWKSURL:      fake.JWKSURL(),
		Issuer:       fake.Issuer(),
		HTTPClient:   fake.server.Client(),
	}))
	return e, fake
}

func startGoogle(t *testing.T, e *testEnv) (state, verifier, nonce string) {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, "/auth/google/start", nil)
	req.Header.Set("Origin", e.cfg.AllowedOrigin)
	rr := httptest.NewRecorder()
	e.server.Handler().ServeHTTP(rr, req)
	if rr.Code != http.StatusFound {
		t.Fatalf("start: %d %s", rr.Code, rr.Body.String())
	}
	loc := rr.Header().Get("Location")
	u, err := url.Parse(loc)
	if err != nil {
		t.Fatal(err)
	}
	q := u.Query()
	state = q.Get("state")
	nonce = q.Get("nonce")
	if state == "" || nonce == "" || q.Get("code_challenge") == "" {
		t.Fatalf("bad auth url %s", loc)
	}
	// Recover verifier from DB via Take would consume it; read by re-putting is hard.
	// Instead: peek via PutOAuthState already done — we need verifier for IssueCode.
	// Pull from store by consuming and re-inserting.
	st, err := e.store.TakeOAuthState(state)
	if err != nil {
		t.Fatal(err)
	}
	verifier = st.CodeVerifier
	if err := e.store.PutOAuthState(st); err != nil {
		t.Fatal(err)
	}
	return state, verifier, nonce
}

func completeGoogleCallback(t *testing.T, e *testEnv, fake *fakeOIDC, state, verifier, nonce string, rec codeRec) string {
	t.Helper()
	rec.Nonce = nonce
	rec.VerifierHash = pkceS256(verifier)
	code := fake.IssueCode(rec)
	req := httptest.NewRequest(http.MethodGet, "/auth/google/callback?code="+url.QueryEscape(code)+"&state="+url.QueryEscape(state), nil)
	rr := httptest.NewRecorder()
	e.server.Handler().ServeHTTP(rr, req)
	if rr.Code != http.StatusFound {
		t.Fatalf("callback: %d %s", rr.Code, rr.Body.String())
	}
	loc := rr.Header().Get("Location")
	u, err := url.Parse(loc)
	if err != nil {
		t.Fatal(err)
	}
	ex := u.Query().Get("code")
	if ex == "" {
		t.Fatalf("no exchange code in %s", loc)
	}
	return ex
}

func TestGoogleFirstTimeAndReturning(t *testing.T) {
	e, fake := googleEnv(t)
	state, verifier, nonce := startGoogle(t, e)
	ex := completeGoogleCallback(t, e, fake, state, verifier, nonce, codeRec{
		Sub: "google-sub-1", Email: "g1@example.com", EmailVerified: true,
	})
	code, out := e.do(http.MethodPost, "/auth/exchange", map[string]string{"code": ex})
	if code != 200 || out["needsSignup"] != true {
		t.Fatalf("exchange first: %d %v", code, out)
	}
	pending := out["session"].(string)
	addr := randomAddress(t)
	key := randomKeyBlobB64()
	ch, n := e.powSolve()
	code, out = e.do(http.MethodPost, "/signup/google", map[string]any{
		"session": pending, "handle": "g_player", "address": addr, "keyBlob": key,
		"pow": map[string]string{"challenge": ch, "nonce": n},
	})
	if code != 200 || out["ok"] != true {
		t.Fatalf("signup google: %d %v", code, out)
	}

	// Returning user
	state2, verifier2, nonce2 := startGoogle(t, e)
	ex2 := completeGoogleCallback(t, e, fake, state2, verifier2, nonce2, codeRec{
		Sub: "google-sub-1", Email: "g1@example.com", EmailVerified: true,
	})
	code, out = e.do(http.MethodPost, "/auth/exchange", map[string]string{"code": ex2})
	if code != 200 || out["needsSignup"] != false {
		t.Fatalf("exchange return: %d %v", code, out)
	}
	if out["handle"] != "g_player" || out["keyBlob"] != key {
		t.Fatalf("return payload: %v", out)
	}
}

func TestGoogleWrongAudience(t *testing.T) {
	e, fake := googleEnv(t)
	state, verifier, nonce := startGoogle(t, e)
	rec := codeRec{Sub: "s", Email: "a@b.co", EmailVerified: true, Aud: "other-client"}
	rec.Nonce = nonce
	rec.VerifierHash = pkceS256(verifier)
	code := fake.IssueCode(rec)
	req := httptest.NewRequest(http.MethodGet, "/auth/google/callback?code="+url.QueryEscape(code)+"&state="+url.QueryEscape(state), nil)
	rr := httptest.NewRecorder()
	e.server.Handler().ServeHTTP(rr, req)
	if rr.Code != http.StatusFound || !strings.Contains(rr.Header().Get("Location"), "auth=token") {
		t.Fatalf("want token reject, got %d %s", rr.Code, rr.Header().Get("Location"))
	}
}

func TestGoogleExpiredToken(t *testing.T) {
	e, fake := googleEnv(t)
	state, verifier, nonce := startGoogle(t, e)
	rec := codeRec{Sub: "s", Email: "a@b.co", EmailVerified: true, ExpOffset: -time.Hour}
	rec.Nonce = nonce
	rec.VerifierHash = pkceS256(verifier)
	code := fake.IssueCode(rec)
	req := httptest.NewRequest(http.MethodGet, "/auth/google/callback?code="+url.QueryEscape(code)+"&state="+url.QueryEscape(state), nil)
	rr := httptest.NewRecorder()
	e.server.Handler().ServeHTTP(rr, req)
	if !strings.Contains(rr.Header().Get("Location"), "auth=token") {
		t.Fatalf("loc %s", rr.Header().Get("Location"))
	}
}

func TestGoogleBadSignature(t *testing.T) {
	e, fake := googleEnv(t)
	state, verifier, nonce := startGoogle(t, e)
	rec := codeRec{Sub: "s", Email: "a@b.co", EmailVerified: true, BadSig: true}
	rec.Nonce = nonce
	rec.VerifierHash = pkceS256(verifier)
	code := fake.IssueCode(rec)
	req := httptest.NewRequest(http.MethodGet, "/auth/google/callback?code="+url.QueryEscape(code)+"&state="+url.QueryEscape(state), nil)
	rr := httptest.NewRecorder()
	e.server.Handler().ServeHTTP(rr, req)
	if !strings.Contains(rr.Header().Get("Location"), "auth=token") {
		t.Fatalf("loc %s", rr.Header().Get("Location"))
	}
}

func TestGoogleUnverifiedEmail(t *testing.T) {
	e, fake := googleEnv(t)
	state, verifier, nonce := startGoogle(t, e)
	rec := codeRec{Sub: "s", Email: "a@b.co", EmailVerified: false}
	rec.Nonce = nonce
	rec.VerifierHash = pkceS256(verifier)
	code := fake.IssueCode(rec)
	req := httptest.NewRequest(http.MethodGet, "/auth/google/callback?code="+url.QueryEscape(code)+"&state="+url.QueryEscape(state), nil)
	rr := httptest.NewRecorder()
	e.server.Handler().ServeHTTP(rr, req)
	if !strings.Contains(rr.Header().Get("Location"), "auth=token") {
		t.Fatalf("loc %s", rr.Header().Get("Location"))
	}
}

func TestGoogleStateMismatch(t *testing.T) {
	e, fake := googleEnv(t)
	_, verifier, nonce := startGoogle(t, e)
	rec := codeRec{Sub: "s", Email: "a@b.co", EmailVerified: true}
	rec.Nonce = nonce
	rec.VerifierHash = pkceS256(verifier)
	code := fake.IssueCode(rec)
	req := httptest.NewRequest(http.MethodGet, "/auth/google/callback?code="+url.QueryEscape(code)+"&state=wrong", nil)
	rr := httptest.NewRecorder()
	e.server.Handler().ServeHTTP(rr, req)
	if !strings.Contains(rr.Header().Get("Location"), "auth=state") {
		t.Fatalf("loc %s", rr.Header().Get("Location"))
	}
}

func TestGooglePKCEMismatch(t *testing.T) {
	e, fake := googleEnv(t)
	state, _, nonce := startGoogle(t, e)
	rec := codeRec{Sub: "s", Email: "a@b.co", EmailVerified: true, VerifierHash: pkceS256("not-the-verifier")}
	rec.Nonce = nonce
	code := fake.IssueCode(rec)
	req := httptest.NewRequest(http.MethodGet, "/auth/google/callback?code="+url.QueryEscape(code)+"&state="+url.QueryEscape(state), nil)
	rr := httptest.NewRecorder()
	e.server.Handler().ServeHTTP(rr, req)
	if !strings.Contains(rr.Header().Get("Location"), "auth=exchange") {
		t.Fatalf("loc %s", rr.Header().Get("Location"))
	}
}

func TestGoogleReplayExchangeCode(t *testing.T) {
	e, fake := googleEnv(t)
	state, verifier, nonce := startGoogle(t, e)
	ex := completeGoogleCallback(t, e, fake, state, verifier, nonce, codeRec{
		Sub: "replay-sub", Email: "r@example.com", EmailVerified: true,
	})
	code, _ := e.do(http.MethodPost, "/auth/exchange", map[string]string{"code": ex})
	if code != 200 {
		t.Fatal(code)
	}
	code, out := e.do(http.MethodPost, "/auth/exchange", map[string]string{"code": ex})
	if code != 400 {
		t.Fatalf("replay: %d %v", code, out)
	}
}

func TestGoogleDuplicateSub(t *testing.T) {
	e, fake := googleEnv(t)
	// First account
	state, verifier, nonce := startGoogle(t, e)
	ex := completeGoogleCallback(t, e, fake, state, verifier, nonce, codeRec{
		Sub: "dup-sub", Email: "d@example.com", EmailVerified: true,
	})
	code, out := e.do(http.MethodPost, "/auth/exchange", map[string]string{"code": ex})
	pending := out["session"].(string)
	ch, n := e.powSolve()
	code, out = e.do(http.MethodPost, "/signup/google", map[string]any{
		"session": pending, "handle": "dup1", "address": randomAddress(t), "keyBlob": randomKeyBlobB64(),
		"pow": map[string]string{"challenge": ch, "nonce": n},
	})
	if code != 200 {
		t.Fatalf("first: %d %v", code, out)
	}
	pending2 := "pending-dup-2"
	if err := e.store.PutPendingGoogle(store.PendingGoogle{
		SessionID: pending2, GoogleSub: "dup-sub", Email: "d@example.com",
		ExpiresAt: time.Now().Add(time.Hour),
	}); err != nil {
		t.Fatal(err)
	}
	ch, n = e.powSolve()
	code, out = e.do(http.MethodPost, "/signup/google", map[string]any{
		"session": pending2, "handle": "dup2", "address": randomAddress(t), "keyBlob": randomKeyBlobB64(),
		"pow": map[string]string{"challenge": ch, "nonce": n},
	})
	if code != 409 || out["error"] != "google account already linked" {
		t.Fatalf("dup sub: %d %v", code, out)
	}
}

// A failed first attempt must not burn the pending session: the retry has to
// work, and a finished signup consumes the session.
func TestGoogleSignupRetryAfterFailure(t *testing.T) {
	e, fake := googleEnv(t)
	state, verifier, nonce := startGoogle(t, e)
	ex := completeGoogleCallback(t, e, fake, state, verifier, nonce, codeRec{
		Sub: "retry-sub", Email: "retry@example.com", EmailVerified: true,
	})
	_, out := e.do(http.MethodPost, "/auth/exchange", map[string]string{"code": ex})
	pending := out["session"].(string)

	// First attempt fails on the proof of work.
	code, out := e.do(http.MethodPost, "/signup/google", map[string]any{
		"session": pending, "handle": "retry1", "address": randomAddress(t), "keyBlob": randomKeyBlobB64(),
		"pow": map[string]string{"challenge": "nope", "nonce": "nope"},
	})
	if code != 400 {
		t.Fatalf("bad pow should be 400, got %d %v", code, out)
	}

	// Same session retried with a good proof succeeds.
	ch, n := e.powSolve()
	code, out = e.do(http.MethodPost, "/signup/google", map[string]any{
		"session": pending, "handle": "retry1", "address": randomAddress(t), "keyBlob": randomKeyBlobB64(),
		"pow": map[string]string{"challenge": ch, "nonce": n},
	})
	if code != 200 || out["ok"] != true {
		t.Fatalf("retry: %d %v", code, out)
	}

	// Now the session is used up.
	ch, n = e.powSolve()
	code, out = e.do(http.MethodPost, "/signup/google", map[string]any{
		"session": pending, "handle": "retry2", "address": randomAddress(t), "keyBlob": randomKeyBlobB64(),
		"pow": map[string]string{"challenge": ch, "nonce": n},
	})
	if code != 401 || out["error"] != "invalid session" {
		t.Fatalf("reuse: %d %v", code, out)
	}
}
