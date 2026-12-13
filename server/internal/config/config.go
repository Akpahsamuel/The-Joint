package config

import (
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"
)

// Config is loaded from the environment.
type Config struct {
	Listen        string
	AllowedOrigin string
	MasterKey     []byte // 32 bytes for AES-256-GCM
	SessionSecret []byte // at least 32 bytes
	DBPath        string

	RPCURL  string
	ChainID string

	FunderMnemonic string // never log
	FunderKeyFile  string

	DripUgnot         int64
	DripFloorUgnot    int64
	DripDailyCapUgnot int64
	// Testnet top-up: a signed-in player whose wallet falls below TopupBelowUgnot gets DripUgnot again,
	// at most TopupsPerDay times a day. Counts toward DripDailyCapUgnot. 0 turns top-ups off.
	TopupBelowUgnot    int64
	TopupsPerDay       int
	SignupsPerIPPerDay int

	POWDifficultyBits int
	POWTTL            time.Duration

	LoginMaxFailures  int
	LoginLockoutBase  time.Duration
	LoginIPRatePerMin int

	SessionTTL time.Duration

	// Google OIDC (enabled when ClientID is set).
	GoogleClientID     string
	GoogleClientSecret string
	GoogleRedirectURL  string
	GoogleAuthURL      string
	GoogleTokenURL     string
	GoogleJWKSURL      string
	GoogleIssuer       string

	// SMTP (password reset). Empty host disables email.
	SMTPHost string
	SMTPPort int
	SMTPUser string
	SMTPPass string
	SMTPFrom string

	AppOrigin string // where to redirect after Google callback (defaults to AllowedOrigin)
}

func Load() (Config, error) {
	c := Config{
		Listen:             envOr("ACCOUNT_LISTEN", ":8080"),
		AllowedOrigin:      strings.TrimSpace(os.Getenv("ACCOUNT_ALLOWED_ORIGIN")),
		DBPath:             envOr("ACCOUNT_DB_PATH", "/data/account.db"),
		RPCURL:             envOr("ACCOUNT_RPC_URL", "https://rpc.onyx.testnets.gno.land:443"),
		ChainID:            envOr("ACCOUNT_CHAIN_ID", "onyx-1"),
		FunderMnemonic:     strings.TrimSpace(os.Getenv("ACCOUNT_FUNDER_MNEMONIC")),
		FunderKeyFile:      strings.TrimSpace(os.Getenv("ACCOUNT_FUNDER_KEY_FILE")),
		DripUgnot:          envInt64("ACCOUNT_DRIP_UGNOT", 1_000_000),
		DripFloorUgnot:     envInt64("ACCOUNT_DRIP_FLOOR_UGNOT", 5_000_000),
		DripDailyCapUgnot:  envInt64("ACCOUNT_DRIP_DAILY_CAP_UGNOT", 100_000_000),
		TopupBelowUgnot:    envInt64("ACCOUNT_TOPUP_BELOW_UGNOT", 100_000),
		TopupsPerDay:       envInt("ACCOUNT_TOPUPS_PER_DAY", 3),
		SignupsPerIPPerDay: envInt("ACCOUNT_SIGNUPS_PER_IP_PER_DAY", 3),
		POWDifficultyBits:  envInt("ACCOUNT_POW_DIFFICULTY", 16),
		POWTTL:             time.Duration(envInt("ACCOUNT_POW_TTL_SECONDS", 300)) * time.Second,
		LoginMaxFailures:   envInt("ACCOUNT_LOGIN_MAX_FAILURES", 5),
		LoginLockoutBase:   time.Duration(envInt("ACCOUNT_LOGIN_LOCKOUT_BASE_SECONDS", 30)) * time.Second,
		LoginIPRatePerMin:  envInt("ACCOUNT_LOGIN_IP_RATE_PER_MIN", 20),
		SessionTTL:         time.Duration(envInt("ACCOUNT_SESSION_TTL_DAYS", 30)) * 24 * time.Hour,

		GoogleClientID:     strings.TrimSpace(os.Getenv("GOOGLE_CLIENT_ID")),
		GoogleClientSecret: strings.TrimSpace(os.Getenv("GOOGLE_CLIENT_SECRET")),
		GoogleRedirectURL:  strings.TrimSpace(os.Getenv("GOOGLE_REDIRECT_URL")),
		GoogleAuthURL:      strings.TrimSpace(os.Getenv("GOOGLE_AUTH_URL")),
		GoogleTokenURL:     strings.TrimSpace(os.Getenv("GOOGLE_TOKEN_URL")),
		GoogleJWKSURL:      strings.TrimSpace(os.Getenv("GOOGLE_JWKS_URL")),
		GoogleIssuer:       strings.TrimSpace(os.Getenv("GOOGLE_ISSUER")),

		SMTPHost: strings.TrimSpace(os.Getenv("SMTP_HOST")),
		SMTPPort: envInt("SMTP_PORT", 587),
		SMTPUser: strings.TrimSpace(os.Getenv("SMTP_USER")),
		SMTPPass: strings.TrimSpace(os.Getenv("SMTP_PASSWORD")),
		SMTPFrom: strings.TrimSpace(os.Getenv("SMTP_FROM")),

		AppOrigin: strings.TrimSpace(os.Getenv("ACCOUNT_APP_ORIGIN")),
	}
	if c.AllowedOrigin == "" {
		return Config{}, errors.New("ACCOUNT_ALLOWED_ORIGIN is required")
	}
	if c.AppOrigin == "" {
		c.AppOrigin = c.AllowedOrigin
	}
	key, err := parseMasterKey(os.Getenv("ACCOUNT_MASTER_KEY"))
	if err != nil {
		return Config{}, err
	}
	c.MasterKey = key
	sess, err := parseSecret(os.Getenv("SESSION_SECRET"), "SESSION_SECRET")
	if err != nil {
		return Config{}, err
	}
	c.SessionSecret = sess

	if c.FunderMnemonic == "" && c.FunderKeyFile != "" {
		b, err := os.ReadFile(c.FunderKeyFile)
		if err != nil {
			return Config{}, fmt.Errorf("read ACCOUNT_FUNDER_KEY_FILE: %w", err)
		}
		c.FunderMnemonic = strings.TrimSpace(string(b))
	}
	if c.FunderMnemonic == "" {
		return Config{}, errors.New("ACCOUNT_FUNDER_MNEMONIC or ACCOUNT_FUNDER_KEY_FILE is required")
	}
	if c.DripUgnot <= 0 {
		return Config{}, errors.New("ACCOUNT_DRIP_UGNOT must be > 0")
	}
	if c.POWDifficultyBits < 8 || c.POWDifficultyBits > 28 {
		return Config{}, errors.New("ACCOUNT_POW_DIFFICULTY must be 8..28")
	}

	if c.GoogleClientID != "" {
		if c.GoogleClientSecret == "" {
			return Config{}, errors.New("GOOGLE_CLIENT_SECRET is required when GOOGLE_CLIENT_ID is set")
		}
		if c.GoogleRedirectURL == "" {
			return Config{}, errors.New("GOOGLE_REDIRECT_URL is required when GOOGLE_CLIENT_ID is set")
		}
	}
	return c, nil
}

func (c Config) SMTPEnabled() bool {
	return c.SMTPHost != "" && c.SMTPFrom != ""
}

func (c Config) GoogleEnabled() bool {
	return c.GoogleClientID != ""
}

func parseMasterKey(raw string) ([]byte, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, errors.New("ACCOUNT_MASTER_KEY is required (32-byte key, base64 or hex)")
	}
	if b, err := base64.StdEncoding.DecodeString(raw); err == nil && len(b) == 32 {
		return b, nil
	}
	if b, err := hex.DecodeString(raw); err == nil && len(b) == 32 {
		return b, nil
	}
	return nil, errors.New("ACCOUNT_MASTER_KEY must decode to exactly 32 bytes (base64 or hex)")
}

func parseSecret(raw, name string) ([]byte, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, fmt.Errorf("%s is required (at least 32 bytes, base64 or hex or raw string ≥32 chars)", name)
	}
	if b, err := base64.StdEncoding.DecodeString(raw); err == nil && len(b) >= 32 {
		return b, nil
	}
	if b, err := hex.DecodeString(raw); err == nil && len(b) >= 32 {
		return b, nil
	}
	if len(raw) >= 32 {
		return []byte(raw), nil
	}
	return nil, fmt.Errorf("%s must be at least 32 bytes", name)
}

func envOr(k, def string) string {
	if v := strings.TrimSpace(os.Getenv(k)); v != "" {
		return v
	}
	return def
}

func envInt(k string, def int) int {
	v := strings.TrimSpace(os.Getenv(k))
	if v == "" {
		return def
	}
	n, err := strconv.Atoi(v)
	if err != nil {
		return def
	}
	return n
}

func envInt64(k string, def int64) int64 {
	v := strings.TrimSpace(os.Getenv(k))
	if v == "" {
		return def
	}
	n, err := strconv.ParseInt(v, 10, 64)
	if err != nil {
		return def
	}
	return n
}
