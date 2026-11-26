package api

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"regexp"
	"strings"
	"time"

	"taverntown/server/internal/config"
	"taverntown/server/internal/cryptox"
	"taverntown/server/internal/drip"
	"taverntown/server/internal/pow"
	"taverntown/server/internal/ratelimit"
	"taverntown/server/internal/store"
)

const maxBody = 1 << 16 // 64 KiB

var handleRe = regexp.MustCompile(`^[a-z0-9_]{3,24}$`)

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
	loginIP *ratelimit.Limiter
	log     *slog.Logger
	http    *http.Server
}

func New(cfg config.Config, st *store.Store, d Dripper, log *slog.Logger) *Server {
	if log == nil {
		log = slog.Default()
	}
	s := &Server{
		cfg:     cfg,
		store:   st,
		pow:     pow.NewStore(cfg.POWDifficultyBits, cfg.POWTTL),
		drip:    d,
		loginIP: ratelimit.New(cfg.LoginIPRatePerMin, time.Minute),
		log:     log,
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", s.handleHealthz)
	mux.HandleFunc("GET /pow", s.handlePOW)
	mux.HandleFunc("GET /handle/{name}", s.handleHandle)
	mux.HandleFunc("POST /signup", s.handleSignup)
	mux.HandleFunc("POST /login", s.handleLogin)
	mux.HandleFunc("GET /drip-status/{address}", s.handleDripStatus)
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
				w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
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
	Handle      string `json:"handle"`
	Password    string `json:"password"`
	Address     string `json:"address"`
	ServerShare string `json:"serverShare"`
	POW         struct {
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
	if len(req.Password) < 8 || len(req.Password) > 200 {
		writeErr(w, http.StatusBadRequest, "bad password")
		return
	}
	if err := drip.ValidateBech32Address(req.Address); err != nil {
		writeErr(w, http.StatusBadRequest, "bad address")
		return
	}
	shareBytes, err := base64.StdEncoding.DecodeString(req.ServerShare)
	if err != nil || len(shareBytes) < 16 || len(shareBytes) > 256 {
		writeErr(w, http.StatusBadRequest, "bad serverShare")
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

	ip := clientIP(r)
	n, err := s.store.SignupCountForIP(ip, time.Now())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal error")
		return
	}
	if n >= s.cfg.SignupsPerIPPerDay {
		writeErr(w, http.StatusTooManyRequests, "signup limit for this network")
		return
	}
	dayTotal, err := s.store.DailyDripTotal(time.Now())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal error")
		return
	}
	if dayTotal+s.cfg.DripUgnot > s.cfg.DripDailyCapUgnot {
		writeErr(w, http.StatusServiceUnavailable, "daily drip cap reached")
		return
	}

	// Pause early if funder is below floor.
	if bal, err := s.drip.FunderBalanceUgnot(); err == nil && bal < s.cfg.DripFloorUgnot {
		writeErr(w, http.StatusServiceUnavailable, "drip paused: funder below floor")
		return
	} else if err != nil {
		s.log.Error("funder balance check failed", "err", err.Error())
		writeErr(w, http.StatusServiceUnavailable, "drip unavailable")
		return
	}

	passHash, err := cryptox.HashPassword(req.Password)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal error")
		return
	}
	encShare, err := cryptox.EncryptShare(s.cfg.MasterKey, shareBytes)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal error")
		return
	}

	acc := store.Account{
		Handle:         handle,
		Address:        req.Address,
		PasswordHash:   passHash,
		ServerShareEnc: encShare,
	}
	if err := s.store.CreateAccount(acc); err != nil {
		if errors.Is(err, store.ErrHandleTaken) {
			writeErr(w, http.StatusConflict, "handle taken")
			return
		}
		if errors.Is(err, store.ErrAddressTaken) {
			writeErr(w, http.StatusConflict, "address taken")
			return
		}
		writeErr(w, http.StatusInternalServerError, "internal error")
		return
	}
	if err := s.store.IncSignupIP(ip, time.Now()); err != nil {
		s.log.Error("signup ip counter", "err", err.Error())
	}

	txHash, err := s.drip.SendDrip(req.Address)
	if err != nil {
		if errors.Is(err, drip.ErrBelowFloor) {
			writeErr(w, http.StatusServiceUnavailable, "drip paused: funder below floor")
			return
		}
		s.log.Error("drip failed after signup", "address", req.Address, "err", err.Error())
		writeErr(w, http.StatusServiceUnavailable, "account created but drip failed; retry later")
		return
	}
	if err := s.store.MarkDripSent(req.Address, txHash); err != nil && !errors.Is(err, store.ErrAlreadyFunded) {
		s.log.Error("mark drip sent", "err", err.Error())
	}
	if err := s.store.AddDailyDrip(time.Now(), s.cfg.DripUgnot); err != nil {
		s.log.Error("daily drip counter", "err", err.Error())
	}
	s.log.Info("signup ok", "handle", handle, "address", req.Address)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

type loginReq struct {
	Handle   string `json:"handle"`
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
	handle := strings.ToLower(strings.TrimSpace(req.Handle))
	generic := "invalid handle or password"

	acc, err := s.store.GetByHandle(handle)
	hash := cryptox.DummyHash
	if err == nil {
		hash = acc.PasswordHash
		if !acc.LockoutUntil.IsZero() && time.Now().Before(acc.LockoutUntil) {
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
				until = time.Now().Add(s.cfg.LoginLockoutBase * time.Duration(1<<min(shift, 6)))
			}
			_ = s.store.RecordLoginFailure(handle, until)
		}
		writeErr(w, http.StatusUnauthorized, generic)
		return
	}
	plain, err := cryptox.DecryptShare(s.cfg.MasterKey, acc.ServerShareEnc)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "internal error")
		return
	}
	_ = s.store.TouchLogin(handle)
	writeJSON(w, http.StatusOK, map[string]string{
		"address":     acc.Address,
		"serverShare": base64.StdEncoding.EncodeToString(plain),
	})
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

func decodeJSON(r *http.Request, dst any) error {
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	err := dec.Decode(dst)
	if err != nil {
		return err
	}
	// reject trailing junk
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
