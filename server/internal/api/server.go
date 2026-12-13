package api

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"

	"thejoint/server/internal/config"
	"thejoint/server/internal/cryptox"
	"thejoint/server/internal/drip"
	"thejoint/server/internal/email"
	"thejoint/server/internal/googleoidc"
	"thejoint/server/internal/pow"
	"thejoint/server/internal/ratelimit"
	"thejoint/server/internal/store"
)

const (
	maxBody       = 1 << 16 // 64 KiB
	keyBlobLen    = 32
	minPassword   = 10
	sessionCookie = "tt_session"
	oauthStateTTL = 10 * time.Minute
	exchangeTTL   = 5 * time.Minute
	pendingTTL    = 30 * time.Minute
	resetTTL      = 30 * time.Minute
)

var (
	handleRe = regexp.MustCompile(`^[a-z0-9_]{3,24}$`)
	emailRe  = regexp.MustCompile(`^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$`)
)

// Dripper is the chain-facing funder (mocked in most tests).
type Dripper interface {
	SendDrip(toAddr string) (txHash string, err error)
	BalanceUgnot(addr string) (int64, error)
	FunderBalanceUgnot() (int64, error)
}

type Server struct {
	cfg     config.Config
	store   *store.Store
	pow     *pow.Store
	drip    Dripper
	mail    email.Sender
	google  *googleoidc.Client
	loginIP *ratelimit.Limiter
	log     *slog.Logger
	http    *http.Server
	now     func() time.Time
	topupMu sync.Mutex // one top-up at a time, so the daily limits cannot be raced
}

func New(cfg config.Config, st *store.Store, d Dripper, mail email.Sender, log *slog.Logger) *Server {
	if log == nil {
		log = slog.Default()
	}
	if mail == nil {
		mail = email.Disabled{}
	}
	var g *googleoidc.Client
	if cfg.GoogleEnabled() {
		g = googleoidc.New(googleoidc.Config{
			ClientID:     cfg.GoogleClientID,
			ClientSecret: cfg.GoogleClientSecret,
			RedirectURL:  cfg.GoogleRedirectURL,
			AuthURL:      cfg.GoogleAuthURL,
			TokenURL:     cfg.GoogleTokenURL,
			JWKSURL:      cfg.GoogleJWKSURL,
			Issuer:       cfg.GoogleIssuer,
		})
	}
	s := &Server{
		cfg:     cfg,
		store:   st,
		pow:     pow.NewStore(cfg.POWDifficultyBits, cfg.POWTTL),
		drip:    d,
		mail:    mail,
		google:  g,
		loginIP: ratelimit.New(cfg.LoginIPRatePerMin, time.Minute),
		log:     log,
		now:     time.Now,
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", s.handleHealthz)
	mux.HandleFunc("GET /pow", s.handlePOW)
	mux.HandleFunc("GET /handle/{name}", s.handleHandle)
	mux.HandleFunc("POST /signup", s.handleSignup)
	mux.HandleFunc("POST /login", s.handleLogin)
	mux.HandleFunc("GET /drip-status/{address}", s.handleDripStatus)
	mux.HandleFunc("POST /topup", s.handleTopup)
	mux.HandleFunc("GET /me", s.handleMe)
	mux.HandleFunc("POST /logout", s.handleLogout)
	mux.HandleFunc("POST /password/reset-request", s.handleResetRequest)
	mux.HandleFunc("POST /password/reset", s.handleReset)
	mux.HandleFunc("GET /auth/google/start", s.handleGoogleStart)
	mux.HandleFunc("GET /auth/google/callback", s.handleGoogleCallback)
	mux.HandleFunc("POST /auth/exchange", s.handleAuthExchange)
	mux.HandleFunc("POST /signup/google", s.handleSignupGoogle)
	s.http = &http.Server{
		Addr:              cfg.Listen,
		Handler:           s.withMiddleware(mux),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    1 << 14,
	}
	return s
}

// SetGoogleClient replaces the Google OIDC client (tests inject a fake).
func (s *Server) SetGoogleClient(c *googleoidc.Client) { s.google = c }

func (s *Server) Handler() http.Handler { return s.http.Handler }

func (s *Server) ListenAndServe() error { return s.http.ListenAndServe() }

func (s *Server) Shutdown(ctx context.Context) error { return s.http.Shutdown(ctx) }

func (s *Server) withMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Cache-Control", "no-store")
		origin := r.Header.Get("Origin")
		if origin != "" {
			if origin == s.cfg.AllowedOrigin {
				w.Header().Set("Access-Control-Allow-Origin", s.cfg.AllowedOrigin)
				w.Header().Set("Vary", "Origin")
				w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
				w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
				w.Header().Set("Access-Control-Allow-Credentials", "true")
			} else if r.Method == http.MethodOptions {
				w.WriteHeader(http.StatusForbidden)
				return
			}
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, maxBody)
		next.ServeHTTP(w, r)
	})
}

func (s *Server) handleHealthz(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) handlePOW(w http.ResponseWriter, r *http.Request) {
	c := s.pow.Issue()
	writeJSON(w, http.StatusOK, map[string]any{
		"challenge":  c.ID,
		"difficulty": c.Difficulty,
	})
}

func (s *Server) handleHandle(w http.ResponseWriter, r *http.Request) {
	name := strings.ToLower(r.PathValue("name"))
	ok := handleRe.MatchString(name)
	avail := false
	if ok {
		a, err := s.store.HandleAvailable(name)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, "internal error")
			return
		}
		avail = a
	}
	writeJSON(w, http.StatusOK, map[string]bool{"available": avail && ok})
}

type signupReq struct {
	Handle   string `json:"handle"`
	Email    string `json:"email"`
	Password string `json:"password"`
	Address  string `json:"address"`
	KeyBlob  string `json:"keyBlob"`
	POW      struct {
		Challenge string `json:"challenge"`
		Nonce     string `json:"nonce"`
	} `json:"pow"`
}

func (s *Server) handleSignup(w http.ResponseWriter, r *http.Request) {
	var req signupReq
	if err := decodeJSON(r, &req); err != nil {
		writeErr(w, http.StatusBadRequest, "bad json")
		return
	}
	handle := strings.ToLower(strings.TrimSpace(req.Handle))
	if !handleRe.MatchString(handle) {
		writeErr(w, http.StatusBadRequest, "bad handle")
		return
	}
	if len(req.Password) < minPassword || len(req.Password) > 200 {
		writeErr(w, http.StatusBadRequest, "bad password")
		return
	}
	emailAddr := strings.ToLower(strings.TrimSpace(req.Email))
	if emailAddr != "" && !emailRe.MatchString(emailAddr) {
		writeErr(w, http.StatusBadRequest, "bad email")
		return
	}
	if err := drip.ValidateBech32Address(req.Address); err != nil {
		writeErr(w, http.StatusBadRequest, "bad address")
		return
	}
	keyBytes, err := decodeKeyBlob(req.KeyBlob)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "bad keyBlob")
		return
	}
	if req.POW.Challenge == "" || req.POW.Nonce == "" {
		writeErr(w, http.StatusBadRequest, "pow required")
		return
	}
	if err := s.pow.Verify(req.POW.Challenge, req.POW.Nonce); err != nil {
		writeErr(w, http.StatusBadRequest, "bad pow")
		return
	}
	if !s.checkSignupLimits(w, r) {
		return
	}

	passHash, err := cryptox.HashPassword(req.Password)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal error")
		return
	}
	enc, err := cryptox.EncryptShare(s.cfg.MasterKey, keyBytes)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal error")
		return
	}
	id, err := s.store.CreateAccount(store.Account{
		Handle:       handle,
		Address:      req.Address,
		KeyBlobEnc:   enc,
		Email:        emailAddr,
		PasswordHash: passHash,
	})
	if err != nil {
		s.writeCreateErr(w, err)
		return
	}
	_ = s.store.IncSignupIP(clientIP(r), s.now())
	if !s.sendDrip(w, req.Address) {
		return
	}
	token, err := s.newSession(id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal error")
		return
	}
	s.setSessionCookie(w, token)
	s.log.Info("signup ok", "handle", handle, "address", req.Address)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "session": token})
}

type loginReq struct {
	Handle   string `json:"handle"`
	Email    string `json:"email"`
	Password string `json:"password"`
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	ip := clientIP(r)
	if !s.loginIP.Allow(ip) {
		writeErr(w, http.StatusTooManyRequests, "too many requests")
		return
	}
	var req loginReq
	if err := decodeJSON(r, &req); err != nil {
		writeErr(w, http.StatusBadRequest, "bad json")
		return
	}
	id := strings.TrimSpace(req.Handle)
	if id == "" {
		id = strings.TrimSpace(req.Email)
	}
	generic := "invalid credentials"

	acc, err := s.store.GetByHandleOrEmail(id)
	hash := cryptox.DummyHash
	if err == nil {
		if acc.PasswordHash == "" {
			writeErr(w, http.StatusUnauthorized, generic)
			return
		}
		hash = acc.PasswordHash
		if !acc.LockoutUntil.IsZero() && s.now().Before(acc.LockoutUntil) {
			writeErr(w, http.StatusTooManyRequests, "too many attempts; try later")
			return
		}
	}
	ok, _ := cryptox.VerifyPassword(hash, req.Password)
	if err != nil || !ok {
		if err == nil {
			fails := acc.FailedLogins + 1
			var until time.Time
			if fails >= s.cfg.LoginMaxFailures {
				shift := fails - s.cfg.LoginMaxFailures + 1
				until = s.now().Add(s.cfg.LoginLockoutBase * time.Duration(1<<min(shift, 6)))
			}
			_ = s.store.RecordLoginFailure(acc.ID, until)
		}
		writeErr(w, http.StatusUnauthorized, generic)
		return
	}
	plain, err := cryptox.DecryptShare(s.cfg.MasterKey, acc.KeyBlobEnc)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal error")
		return
	}
	_ = s.store.TouchLogin(acc.ID)
	token, err := s.newSession(acc.ID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal error")
		return
	}
	s.setSessionCookie(w, token)
	writeJSON(w, http.StatusOK, map[string]string{
		"handle":  acc.Handle,
		"address": acc.Address,
		"keyBlob": base64.StdEncoding.EncodeToString(plain),
		"session": token,
	})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	acc, ok := s.accountFromRequest(w, r)
	if !ok {
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"handle":  acc.Handle,
		"address": acc.Address,
		"email":   acc.Email,
		"google":  acc.GoogleSub != "",
	})
}

func (s *Server) handleLogout(w http.ResponseWriter, r *http.Request) {
	if sid, ok := s.parseSessionToken(s.sessionToken(r)); ok {
		_ = s.store.DeleteSession(sid)
	}
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookie,
		Value:    "",
		Path:     "/",
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   true,
		SameSite: http.SameSiteLaxMode,
	})
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleDripStatus(w http.ResponseWriter, r *http.Request) {
	addr := r.PathValue("address")
	if err := drip.ValidateBech32Address(addr); err != nil {
		writeErr(w, http.StatusBadRequest, "bad address")
		return
	}
	funded, _ := s.store.DripStatus(addr)
	bal, err := s.drip.BalanceUgnot(addr)
	if err != nil {
		bal = 0
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"funded":       funded,
		"balanceUgnot": bal,
	})
}

type resetReq struct {
	Email string `json:"email"`
}

func (s *Server) handleResetRequest(w http.ResponseWriter, r *http.Request) {
	start := s.now()
	var req resetReq
	_ = decodeJSON(r, &req)
	emailAddr := strings.ToLower(strings.TrimSpace(req.Email))
	// Always 202 with constant-ish timing.
	defer func() {
		elapsed := s.now().Sub(start)
		if elapsed < 200*time.Millisecond {
			time.Sleep(200*time.Millisecond - elapsed)
		}
		writeJSON(w, http.StatusAccepted, map[string]bool{"ok": true})
	}()
	if !s.cfg.SMTPEnabled() || emailAddr == "" || !emailRe.MatchString(emailAddr) {
		return
	}
	acc, err := s.store.GetByEmail(emailAddr)
	if err != nil || acc.PasswordHash == "" {
		return
	}
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return
	}
	hash := store.HashToken(raw)
	if err := s.store.PutPasswordReset(hash, acc.ID, s.now().Add(resetTTL)); err != nil {
		return
	}
	token := hex.EncodeToString(raw)
	link := strings.TrimRight(s.cfg.AppOrigin, "/") + "/reset?token=" + url.QueryEscape(token)
	body := "Reset your The Joint password using this link (expires in 30 minutes):\n\n" + link + "\n"
	if err := s.mail.Send(emailAddr, "The Joint password reset", body); err != nil {
		s.log.Error("smtp send failed")
	}
}

type resetConfirm struct {
	Token       string `json:"token"`
	NewPassword string `json:"newPassword"`
}

func (s *Server) handleReset(w http.ResponseWriter, r *http.Request) {
	var req resetConfirm
	if err := decodeJSON(r, &req); err != nil {
		writeErr(w, http.StatusBadRequest, "bad json")
		return
	}
	if len(req.NewPassword) < minPassword || len(req.NewPassword) > 200 {
		writeErr(w, http.StatusBadRequest, "bad password")
		return
	}
	raw, err := hex.DecodeString(strings.TrimSpace(req.Token))
	if err != nil || len(raw) != 32 {
		writeErr(w, http.StatusBadRequest, "invalid or expired token")
		return
	}
	accountID, err := s.store.TakePasswordReset(store.HashToken(raw))
	if err != nil {
		writeErr(w, http.StatusBadRequest, "invalid or expired token")
		return
	}
	hash, err := cryptox.HashPassword(req.NewPassword)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal error")
		return
	}
	if err := s.store.SetPassword(accountID, hash); err != nil {
		writeErr(w, http.StatusInternalServerError, "internal error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleGoogleStart(w http.ResponseWriter, r *http.Request) {
	if s.google == nil {
		writeErr(w, http.StatusServiceUnavailable, "google sign-in not configured")
		return
	}
	state, err := googleoidc.RandomURLToken(32)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal error")
		return
	}
	verifier, err := googleoidc.RandomURLToken(32)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal error")
		return
	}
	nonce, err := googleoidc.RandomURLToken(16)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal error")
		return
	}
	if err := s.store.PutOAuthState(store.OAuthState{
		State: state, CodeVerifier: verifier, Nonce: nonce,
		ExpiresAt: s.now().Add(oauthStateTTL),
	}); err != nil {
		writeErr(w, http.StatusInternalServerError, "internal error")
		return
	}
	http.Redirect(w, r, s.google.AuthCodeURL(state, googleoidc.PKCEChallenge(verifier), nonce), http.StatusFound)
}

func (s *Server) handleGoogleCallback(w http.ResponseWriter, r *http.Request) {
	if s.google == nil {
		writeErr(w, http.StatusServiceUnavailable, "google sign-in not configured")
		return
	}
	q := r.URL.Query()
	if q.Get("error") != "" {
		s.log.Error("google callback returned an error", "google_error", q.Get("error"))
		http.Redirect(w, r, s.cfg.AppOrigin+"/?auth=error", http.StatusFound)
		return
	}
	state := q.Get("state")
	code := q.Get("code")
	st, err := s.store.TakeOAuthState(state)
	if err != nil {
		s.log.Error("google callback: unknown or expired state")
		http.Redirect(w, r, s.cfg.AppOrigin+"/?auth=state", http.StatusFound)
		return
	}
	tr, err := s.google.Exchange(r.Context(), code, st.CodeVerifier)
	if err != nil {
		s.log.Error("google token exchange failed", "reason", err.Error())
		http.Redirect(w, r, s.cfg.AppOrigin+"/?auth=exchange", http.StatusFound)
		return
	}
	claims, err := s.google.VerifyIDToken(r.Context(), tr.IDToken, st.Nonce)
	if err != nil {
		s.log.Error("google id token rejected", "reason", err.Error())
		http.Redirect(w, r, s.cfg.AppOrigin+"/?auth=token", http.StatusFound)
		return
	}
	acc, accErr := s.store.GetByGoogleSub(claims.Sub)
	accountID := int64(0)
	if accErr == nil {
		accountID = acc.ID
	}
	exCode, err := googleoidc.RandomURLToken(24)
	if err != nil {
		http.Redirect(w, r, s.cfg.AppOrigin+"/?auth=error", http.StatusFound)
		return
	}
	if err := s.store.PutExchangeCode(store.ExchangeCode{
		Code: exCode, GoogleSub: claims.Sub, Email: claims.Email,
		EmailVerified: claims.EmailVerified, AccountID: accountID,
		ExpiresAt: s.now().Add(exchangeTTL),
	}); err != nil {
		http.Redirect(w, r, s.cfg.AppOrigin+"/?auth=error", http.StatusFound)
		return
	}
	// One-time code in query (fragment would not reach a server round-trip; app reads query).
	dest := strings.TrimRight(s.cfg.AppOrigin, "/") + "/auth/callback?code=" + url.QueryEscape(exCode)
	http.Redirect(w, r, dest, http.StatusFound)
}

type exchangeReq struct {
	Code string `json:"code"`
}

func (s *Server) handleAuthExchange(w http.ResponseWriter, r *http.Request) {
	var req exchangeReq
	if err := decodeJSON(r, &req); err != nil {
		writeErr(w, http.StatusBadRequest, "bad json")
		return
	}
	ex, err := s.store.TakeExchangeCode(strings.TrimSpace(req.Code))
	if err != nil {
		writeErr(w, http.StatusBadRequest, "invalid or expired code")
		return
	}
	if ex.AccountID == 0 {
		pendingID, err := googleoidc.RandomURLToken(24)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, "internal error")
			return
		}
		if err := s.store.PutPendingGoogle(store.PendingGoogle{
			SessionID: pendingID, GoogleSub: ex.GoogleSub, Email: ex.Email,
			ExpiresAt: s.now().Add(pendingTTL),
		}); err != nil {
			writeErr(w, http.StatusInternalServerError, "internal error")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"needsSignup": true,
			"session":     pendingID,
		})
		return
	}
	acc, err := s.store.GetByID(ex.AccountID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal error")
		return
	}
	plain, err := cryptox.DecryptShare(s.cfg.MasterKey, acc.KeyBlobEnc)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal error")
		return
	}
	_ = s.store.TouchLogin(acc.ID)
	token, err := s.newSession(acc.ID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal error")
		return
	}
	s.setSessionCookie(w, token)
	writeJSON(w, http.StatusOK, map[string]any{
		"needsSignup": false,
		"handle":      acc.Handle,
		"address":     acc.Address,
		"keyBlob":     base64.StdEncoding.EncodeToString(plain),
		"session":     token,
	})
}

type signupGoogleReq struct {
	Session string `json:"session"`
	Handle  string `json:"handle"`
	Address string `json:"address"`
	KeyBlob string `json:"keyBlob"`
	POW     struct {
		Challenge string `json:"challenge"`
		Nonce     string `json:"nonce"`
	} `json:"pow"`
}

func (s *Server) handleSignupGoogle(w http.ResponseWriter, r *http.Request) {
	var req signupGoogleReq
	if err := decodeJSON(r, &req); err != nil {
		writeErr(w, http.StatusBadRequest, "bad json")
		return
	}
	pending, err := s.store.PeekPendingGoogle(strings.TrimSpace(req.Session))
	if err != nil {
		writeErr(w, http.StatusUnauthorized, "invalid session")
		return
	}
	handle := strings.ToLower(strings.TrimSpace(req.Handle))
	if !handleRe.MatchString(handle) {
		writeErr(w, http.StatusBadRequest, "bad handle")
		return
	}
	if err := drip.ValidateBech32Address(req.Address); err != nil {
		writeErr(w, http.StatusBadRequest, "bad address")
		return
	}
	keyBytes, err := decodeKeyBlob(req.KeyBlob)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "bad keyBlob")
		return
	}
	if req.POW.Challenge == "" || req.POW.Nonce == "" {
		writeErr(w, http.StatusBadRequest, "pow required")
		return
	}
	if err := s.pow.Verify(req.POW.Challenge, req.POW.Nonce); err != nil {
		writeErr(w, http.StatusBadRequest, "bad pow")
		return
	}
	if !s.checkSignupLimits(w, r) {
		return
	}
	enc, err := cryptox.EncryptShare(s.cfg.MasterKey, keyBytes)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal error")
		return
	}
	id, err := s.store.CreateAccount(store.Account{
		Handle:     handle,
		Address:    req.Address,
		KeyBlobEnc: enc,
		Email:      pending.Email,
		GoogleSub:  pending.GoogleSub,
	})
	if err != nil {
		s.log.Warn("google signup failed", "handle", handle, "err", err)
		s.writeCreateErr(w, err)
		return
	}
	_ = s.store.DeletePendingGoogle(pending.SessionID)
	_ = s.store.IncSignupIP(clientIP(r), s.now())
	if !s.sendDrip(w, req.Address) {
		return
	}
	token, err := s.newSession(id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal error")
		return
	}
	s.setSessionCookie(w, token)
	s.log.Info("google signup ok", "handle", handle, "address", req.Address)
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"handle":  handle,
		"address": req.Address,
		"session": token,
	})
}

// handleTopup sends testnet GNOT again to a signed-in player whose wallet can no longer pay
// network fees. Testnet only: bounded per account per day, by the shared daily drip cap and
// by the funder floor. Answers toppedUp:false when the wallet does not need it.
func (s *Server) handleTopup(w http.ResponseWriter, r *http.Request) {
	acc, ok := s.accountFromRequest(w, r)
	if !ok {
		return
	}
	if s.cfg.TopupBelowUgnot <= 0 || s.cfg.TopupsPerDay <= 0 {
		writeErr(w, http.StatusForbidden, "top-ups are off")
		return
	}
	s.topupMu.Lock()
	defer s.topupMu.Unlock()
	bal, err := s.drip.BalanceUgnot(acc.Address)
	if err != nil {
		writeErr(w, http.StatusServiceUnavailable, "balance unavailable")
		return
	}
	if bal >= s.cfg.TopupBelowUgnot {
		writeJSON(w, http.StatusOK, map[string]any{"toppedUp": false, "balanceUgnot": bal})
		return
	}
	n, err := s.store.TopupCount(acc.ID, s.now())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal error")
		return
	}
	if n >= s.cfg.TopupsPerDay {
		writeErr(w, http.StatusTooManyRequests, "top-up limit for today reached")
		return
	}
	if !s.checkDripBudget(w) {
		return
	}
	hash, err := s.drip.SendDrip(acc.Address)
	if err != nil {
		if errors.Is(err, drip.ErrBelowFloor) {
			writeErr(w, http.StatusServiceUnavailable, "drip paused: funder below floor")
			return
		}
		s.log.Error("top-up failed", "handle", acc.Handle, "err", err.Error())
		writeErr(w, http.StatusServiceUnavailable, "top-up failed; try again")
		return
	}
	if err := s.store.IncTopup(acc.ID, s.now()); err != nil {
		s.log.Error("top-up counter", "err", err.Error())
	}
	if err := s.store.AddDailyDrip(s.now(), s.cfg.DripUgnot); err != nil {
		s.log.Error("daily drip counter", "err", err.Error())
	}
	s.log.Info("top-up ok", "handle", acc.Handle, "address", acc.Address, "tx", hash)
	writeJSON(w, http.StatusOK, map[string]any{
		"toppedUp":     true,
		"txHash":       hash,
		"balanceUgnot": bal + s.cfg.DripUgnot,
	})
}

func (s *Server) checkSignupLimits(w http.ResponseWriter, r *http.Request) bool {
	ip := clientIP(r)
	n, err := s.store.SignupCountForIP(ip, s.now())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal error")
		return false
	}
	if n >= s.cfg.SignupsPerIPPerDay {
		writeErr(w, http.StatusTooManyRequests, "signup limit for this network")
		return false
	}
	return s.checkDripBudget(w)
}

// checkDripBudget refuses a send that would pass the shared daily cap or drop the funder below its floor.
func (s *Server) checkDripBudget(w http.ResponseWriter) bool {
	dayTotal, err := s.store.DailyDripTotal(s.now())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal error")
		return false
	}
	if dayTotal+s.cfg.DripUgnot > s.cfg.DripDailyCapUgnot {
		writeErr(w, http.StatusServiceUnavailable, "daily drip cap reached")
		return false
	}
	if bal, err := s.drip.FunderBalanceUgnot(); err == nil && bal < s.cfg.DripFloorUgnot {
		writeErr(w, http.StatusServiceUnavailable, "drip paused: funder below floor")
		return false
	} else if err != nil {
		s.log.Error("funder balance check failed", "err", err.Error())
		writeErr(w, http.StatusServiceUnavailable, "drip unavailable")
		return false
	}
	return true
}

func (s *Server) sendDrip(w http.ResponseWriter, address string) bool {
	txHash, err := s.drip.SendDrip(address)
	if err != nil {
		if errors.Is(err, drip.ErrBelowFloor) {
			writeErr(w, http.StatusServiceUnavailable, "drip paused: funder below floor")
			return false
		}
		s.log.Error("drip failed after signup", "address", address, "err", err.Error())
		writeErr(w, http.StatusServiceUnavailable, "account created but drip failed; retry later")
		return false
	}
	if err := s.store.MarkDripSent(address, txHash); err != nil && !errors.Is(err, store.ErrAlreadyFunded) {
		s.log.Error("mark drip sent", "err", err.Error())
	}
	if err := s.store.AddDailyDrip(s.now(), s.cfg.DripUgnot); err != nil {
		s.log.Error("daily drip counter", "err", err.Error())
	}
	return true
}

func (s *Server) writeCreateErr(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, store.ErrHandleTaken):
		writeErr(w, http.StatusConflict, "handle taken")
	case errors.Is(err, store.ErrAddressTaken):
		writeErr(w, http.StatusConflict, "address taken")
	case errors.Is(err, store.ErrEmailTaken):
		writeErr(w, http.StatusConflict, "email taken")
	case errors.Is(err, store.ErrGoogleTaken):
		writeErr(w, http.StatusConflict, "google account already linked")
	default:
		writeErr(w, http.StatusInternalServerError, "internal error")
	}
}

// newSession stores an opaque id and returns an HMAC-signed token for the client.
func (s *Server) newSession(accountID int64) (token string, err error) {
	id, err := googleoidc.RandomURLToken(32)
	if err != nil {
		return "", err
	}
	if _, err := s.store.CreateSession(id, accountID, s.cfg.SessionTTL); err != nil {
		return "", err
	}
	return s.signSession(id), nil
}

func (s *Server) signSession(id string) string {
	mac := hmac.New(sha256.New, s.cfg.SessionSecret)
	_, _ = mac.Write([]byte(id))
	sum := mac.Sum(nil)[:16]
	return id + "." + base64.RawURLEncoding.EncodeToString(sum)
}

func (s *Server) parseSessionToken(token string) (id string, ok bool) {
	token = strings.TrimSpace(token)
	i := strings.LastIndex(token, ".")
	if i <= 0 {
		return "", false
	}
	id, sig := token[:i], token[i+1:]
	raw, err := base64.RawURLEncoding.DecodeString(sig)
	if err != nil || len(raw) != 16 {
		return "", false
	}
	mac := hmac.New(sha256.New, s.cfg.SessionSecret)
	_, _ = mac.Write([]byte(id))
	if !hmac.Equal(raw, mac.Sum(nil)[:16]) {
		return "", false
	}
	return id, true
}

func (s *Server) setSessionCookie(w http.ResponseWriter, token string) {
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookie,
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		Secure:   true,
		SameSite: http.SameSiteLaxMode,
		MaxAge:   int(s.cfg.SessionTTL.Seconds()),
	})
}

func (s *Server) sessionToken(r *http.Request) string {
	if c, err := r.Cookie(sessionCookie); err == nil && c.Value != "" {
		return c.Value
	}
	auth := r.Header.Get("Authorization")
	if strings.HasPrefix(strings.ToLower(auth), "bearer ") {
		return strings.TrimSpace(auth[7:])
	}
	return ""
}

func (s *Server) accountFromRequest(w http.ResponseWriter, r *http.Request) (store.Account, bool) {
	token := s.sessionToken(r)
	sid, ok := s.parseSessionToken(token)
	if !ok {
		writeErr(w, http.StatusUnauthorized, "unauthorized")
		return store.Account{}, false
	}
	sess, err := s.store.GetSession(sid)
	if err != nil {
		writeErr(w, http.StatusUnauthorized, "unauthorized")
		return store.Account{}, false
	}
	acc, err := s.store.GetByID(sess.AccountID)
	if err != nil {
		writeErr(w, http.StatusUnauthorized, "unauthorized")
		return store.Account{}, false
	}
	return acc, true
}

func decodeKeyBlob(b64 string) ([]byte, error) {
	b, err := base64.StdEncoding.DecodeString(b64)
	if err != nil {
		return nil, err
	}
	if len(b) != keyBlobLen {
		return nil, errors.New("keyBlob must be 32 bytes")
	}
	return b, nil
}

func decodeJSON(r *http.Request, dst any) error {
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	err := dec.Decode(dst)
	if err != nil {
		return err
	}
	if err := dec.Decode(&struct{}{}); err != io.EOF {
		return errors.New("trailing junk")
	}
	return nil
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func writeErr(w http.ResponseWriter, code int, msg string) {
	writeJSON(w, code, map[string]string{"error": msg})
}

func clientIP(r *http.Request) string {
	if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
		parts := strings.Split(xff, ",")
		return strings.TrimSpace(parts[0])
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}
