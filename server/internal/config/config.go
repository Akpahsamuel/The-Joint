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

// Config is loaded from the environment. The process refuses to start without
// a master key and an allowed origin.
type Config struct {
	Listen       string
	AllowedOrigin string
	MasterKey    []byte // 32 bytes for AES-256-GCM
	DBPath       string

	RPCURL  string
	ChainID string

	FunderMnemonic string // never log
	FunderKeyFile  string // path to a file that holds the mnemonic (preferred in deploy)

	DripUgnot          int64
	DripFloorUgnot     int64
	DripDailyCapUgnot  int64
	SignupsPerIPPerDay int

	POWDifficultyBits int
	POWTTL            time.Duration

	LoginMaxFailures   int
	LoginLockoutBase   time.Duration
	LoginIPRatePerMin  int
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
		SignupsPerIPPerDay: envInt("ACCOUNT_SIGNUPS_PER_IP_PER_DAY", 3),
		POWDifficultyBits:  envInt("ACCOUNT_POW_DIFFICULTY", 16),
		POWTTL:             time.Duration(envInt("ACCOUNT_POW_TTL_SECONDS", 300)) * time.Second,
		LoginMaxFailures:   envInt("ACCOUNT_LOGIN_MAX_FAILURES", 5),
		LoginLockoutBase:   time.Duration(envInt("ACCOUNT_LOGIN_LOCKOUT_BASE_SECONDS", 30)) * time.Second,
		LoginIPRatePerMin:  envInt("ACCOUNT_LOGIN_IP_RATE_PER_MIN", 20),
	}
	if c.AllowedOrigin == "" {
		return Config{}, errors.New("ACCOUNT_ALLOWED_ORIGIN is required")
	}
	key, err := parseMasterKey(os.Getenv("ACCOUNT_MASTER_KEY"))
	if err != nil {
		return Config{}, err
	}
	c.MasterKey = key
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
	return c, nil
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
