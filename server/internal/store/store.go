package store

import (
	"database/sql"
	"errors"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

var (
	ErrHandleTaken   = errors.New("handle taken")
	ErrAddressTaken  = errors.New("address taken")
	ErrNotFound      = errors.New("not found")
	ErrAlreadyFunded = errors.New("already funded")
)

type Account struct {
	Handle           string
	Address          string
	PasswordHash     string
	ServerShareEnc   string
	CreatedAt        time.Time
	LastLoginAt      time.Time
	DripSent         bool
	DripTxHash       string
	FailedLogins     int
	LockoutUntil     time.Time
}

type Store struct {
	db *sql.DB
}

func Open(path string) (*Store, error) {
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(`PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;`); err != nil {
		_ = db.Close()
		return nil, err
	}
	s := &Store{db: db}
	if err := s.migrate(); err != nil {
		_ = db.Close()
		return nil, err
	}
	return s, nil
}

func (s *Store) Close() error { return s.db.Close() }

func (s *Store) migrate() error {
	_, err := s.db.Exec(`
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY
);
CREATE TABLE IF NOT EXISTS accounts (
  handle TEXT PRIMARY KEY COLLATE NOCASE,
  address TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  server_share_enc TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_login_at TEXT NOT NULL,
  drip_sent INTEGER NOT NULL DEFAULT 0,
  drip_tx_hash TEXT NOT NULL DEFAULT '',
  failed_logins INTEGER NOT NULL DEFAULT 0,
  lockout_until TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS signup_ips (
  ip TEXT NOT NULL,
  day TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (ip, day)
);
CREATE TABLE IF NOT EXISTS drip_daily (
  day TEXT NOT NULL PRIMARY KEY,
  ugnot INTEGER NOT NULL
);
`)
	if err != nil {
		return err
	}
	var n int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM schema_migrations WHERE version = 1`).Scan(&n); err != nil {
		return err
	}
	if n == 0 {
		if _, err := s.db.Exec(`INSERT INTO schema_migrations(version) VALUES (1)`); err != nil {
			return err
		}
	}
	return nil
}

func (s *Store) HandleAvailable(handle string) (bool, error) {
	var n int
	err := s.db.QueryRow(`SELECT COUNT(*) FROM accounts WHERE handle = ?`, strings.ToLower(handle)).Scan(&n)
	return n == 0, err
}

func (s *Store) CreateAccount(a Account) error {
	a.Handle = strings.ToLower(a.Handle)
	if a.CreatedAt.IsZero() {
		a.CreatedAt = time.Now().UTC()
	}
	if a.LastLoginAt.IsZero() {
		a.LastLoginAt = a.CreatedAt
	}
	_, err := s.db.Exec(`
INSERT INTO accounts(handle, address, password_hash, server_share_enc, created_at, last_login_at, drip_sent, drip_tx_hash, failed_logins, lockout_until)
VALUES (?, ?, ?, ?, ?, ?, 0, '', 0, '')`,
		a.Handle, a.Address, a.PasswordHash, a.ServerShareEnc,
		a.CreatedAt.UTC().Format(time.RFC3339Nano),
		a.LastLoginAt.UTC().Format(time.RFC3339Nano),
	)
	if err != nil {
		msg := strings.ToLower(err.Error())
		if strings.Contains(msg, "unique") {
			if strings.Contains(msg, "address") {
				return ErrAddressTaken
			}
			return ErrHandleTaken
		}
		return err
	}
	return nil
}

func (s *Store) GetByHandle(handle string) (Account, error) {
	row := s.db.QueryRow(`
SELECT handle, address, password_hash, server_share_enc, created_at, last_login_at, drip_sent, drip_tx_hash, failed_logins, lockout_until
FROM accounts WHERE handle = ?`, strings.ToLower(handle))
	return scanAccount(row)
}

func (s *Store) GetByAddress(address string) (Account, error) {
	row := s.db.QueryRow(`
SELECT handle, address, password_hash, server_share_enc, created_at, last_login_at, drip_sent, drip_tx_hash, failed_logins, lockout_until
FROM accounts WHERE address = ?`, address)
	return scanAccount(row)
}

func scanAccount(row *sql.Row) (Account, error) {
	var a Account
	var created, last, lock string
	var drip int
	err := row.Scan(&a.Handle, &a.Address, &a.PasswordHash, &a.ServerShareEnc, &created, &last, &drip, &a.DripTxHash, &a.FailedLogins, &lock)
	if errors.Is(err, sql.ErrNoRows) {
		return Account{}, ErrNotFound
	}
	if err != nil {
		return Account{}, err
	}
	a.DripSent = drip != 0
	a.CreatedAt, _ = time.Parse(time.RFC3339Nano, created)
	a.LastLoginAt, _ = time.Parse(time.RFC3339Nano, last)
	if lock != "" {
		a.LockoutUntil, _ = time.Parse(time.RFC3339Nano, lock)
	}
	return a, nil
}

func (s *Store) TouchLogin(handle string) error {
	_, err := s.db.Exec(`UPDATE accounts SET last_login_at = ?, failed_logins = 0, lockout_until = '' WHERE handle = ?`,
		time.Now().UTC().Format(time.RFC3339Nano), strings.ToLower(handle))
	return err
}

func (s *Store) RecordLoginFailure(handle string, lockoutUntil time.Time) error {
	lock := ""
	if !lockoutUntil.IsZero() {
		lock = lockoutUntil.UTC().Format(time.RFC3339Nano)
	}
	_, err := s.db.Exec(`UPDATE accounts SET failed_logins = failed_logins + 1, lockout_until = ? WHERE handle = ?`,
		lock, strings.ToLower(handle))
	return err
}

func (s *Store) MarkDripSent(address, txHash string) error {
	res, err := s.db.Exec(`UPDATE accounts SET drip_sent = 1, drip_tx_hash = ? WHERE address = ? AND drip_sent = 0`, txHash, address)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrAlreadyFunded
	}
	return nil
}

func (s *Store) DripStatus(address string) (funded bool, err error) {
	err = s.db.QueryRow(`SELECT drip_sent FROM accounts WHERE address = ?`, address).Scan(&funded)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return funded, err
}

func dayKey(t time.Time) string { return t.UTC().Format("2006-01-02") }

func (s *Store) SignupCountForIP(ip string, t time.Time) (int, error) {
	var n int
	err := s.db.QueryRow(`SELECT count FROM signup_ips WHERE ip = ? AND day = ?`, ip, dayKey(t)).Scan(&n)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, nil
	}
	return n, err
}

func (s *Store) IncSignupIP(ip string, t time.Time) error {
	day := dayKey(t)
	_, err := s.db.Exec(`
INSERT INTO signup_ips(ip, day, count) VALUES (?, ?, 1)
ON CONFLICT(ip, day) DO UPDATE SET count = count + 1`, ip, day)
	return err
}

func (s *Store) DailyDripTotal(t time.Time) (int64, error) {
	var n int64
	err := s.db.QueryRow(`SELECT ugnot FROM drip_daily WHERE day = ?`, dayKey(t)).Scan(&n)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, nil
	}
	return n, err
}

func (s *Store) AddDailyDrip(t time.Time, ugnot int64) error {
	day := dayKey(t)
	_, err := s.db.Exec(`
INSERT INTO drip_daily(day, ugnot) VALUES (?, ?)
ON CONFLICT(day) DO UPDATE SET ugnot = ugnot + excluded.ugnot`, day, ugnot)
	return err
}

// DumpShareCiphertexts returns encrypted share blobs (for encryption-at-rest tests).
func (s *Store) DumpShareCiphertexts() ([]string, error) {
	rows, err := s.db.Query(`SELECT server_share_enc FROM accounts`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var v string
		if err := rows.Scan(&v); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}
