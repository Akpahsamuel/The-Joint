package store

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

var (
	ErrHandleTaken   = errors.New("handle taken")
	ErrAddressTaken  = errors.New("address taken")
	ErrEmailTaken    = errors.New("email taken")
	ErrGoogleTaken   = errors.New("google sub taken")
	ErrNotFound      = errors.New("not found")
	ErrAlreadyFunded = errors.New("already funded")
)

// Account is one player record. PasswordHash and/or GoogleSub may be set.
type Account struct {
	ID           int64
	Handle       string
	Address      string
	KeyBlobEnc   string
	Email        string // lower-cased; empty if unset
	PasswordHash string // empty for Google-only
	GoogleSub    string // empty if no Google link
	CreatedAt    time.Time
	LastLoginAt  time.Time
	DripSent     bool
	DripTxHash   string
	FailedLogins int
	LockoutUntil time.Time
}

type Session struct {
	ID        string
	AccountID int64
	ExpiresAt time.Time
	CreatedAt time.Time
}

type OAuthState struct {
	State        string
	CodeVerifier string
	Nonce        string
	ExpiresAt    time.Time
}

// ExchangeCode is a one-time bridge from Google callback to the app.
type ExchangeCode struct {
	Code          string
	GoogleSub     string
	Email         string
	EmailVerified bool
	AccountID     int64 // 0 = needs signup
	ExpiresAt     time.Time
	Used          bool
}

type PendingGoogle struct {
	SessionID string
	GoogleSub string
	Email     string
	ExpiresAt time.Time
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
	// Hackathon build: clean cut to schema v2 (key custody + identities).
	_, err := s.db.Exec(`
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY
);
`)
	if err != nil {
		return err
	}
	// Added after v2: testnet top-ups per account per day. Safe to run on every start.
	if _, err := s.db.Exec(`
CREATE TABLE IF NOT EXISTS topups (
  account_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (account_id, day)
);`); err != nil {
		return err
	}
	var ver int
	_ = s.db.QueryRow(`SELECT COALESCE(MAX(version), 0) FROM schema_migrations`).Scan(&ver)
	if ver >= 2 {
		return nil
	}
	// Drop v1 tables if present.
	for _, q := range []string{
		`DROP TABLE IF EXISTS accounts`,
		`DROP TABLE IF EXISTS signup_ips`,
		`DROP TABLE IF EXISTS drip_daily`,
	} {
		if _, err := s.db.Exec(q); err != nil {
			return err
		}
	}
	_, err = s.db.Exec(`
CREATE TABLE accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  handle TEXT NOT NULL UNIQUE COLLATE NOCASE,
  address TEXT NOT NULL UNIQUE,
  key_blob_enc TEXT NOT NULL,
  email TEXT UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL DEFAULT '',
  google_sub TEXT UNIQUE,
  created_at TEXT NOT NULL,
  last_login_at TEXT NOT NULL,
  drip_sent INTEGER NOT NULL DEFAULT 0,
  drip_tx_hash TEXT NOT NULL DEFAULT '',
  failed_logins INTEGER NOT NULL DEFAULT 0,
  lockout_until TEXT NOT NULL DEFAULT ''
);
CREATE TABLE signup_ips (
  ip TEXT NOT NULL,
  day TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (ip, day)
);
CREATE TABLE drip_daily (
  day TEXT NOT NULL PRIMARY KEY,
  ugnot INTEGER NOT NULL
);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY(account_id) REFERENCES accounts(id) ON DELETE CASCADE
);
CREATE TABLE oauth_states (
  state TEXT PRIMARY KEY,
  code_verifier TEXT NOT NULL,
  nonce TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE exchange_codes (
  code TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  email_verified INTEGER NOT NULL DEFAULT 0,
  account_id INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE pending_google (
  session_id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  expires_at TEXT NOT NULL
);
CREATE TABLE password_resets (
  token_hash TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL,
  expires_at TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY(account_id) REFERENCES accounts(id) ON DELETE CASCADE
);
INSERT INTO schema_migrations(version) VALUES (2);
`)
	return err
}

func dayKey(t time.Time) string { return t.UTC().Format("2006-01-02") }

// TopupCount is how many testnet top-ups an account got on t's day.
func (s *Store) TopupCount(accountID int64, t time.Time) (int, error) {
	var n int
	err := s.db.QueryRow(`SELECT count FROM topups WHERE account_id = ? AND day = ?`, accountID, dayKey(t)).Scan(&n)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, nil
	}
	return n, err
}

func (s *Store) IncTopup(accountID int64, t time.Time) error {
	_, err := s.db.Exec(`
INSERT INTO topups(account_id, day, count) VALUES (?, ?, 1)
ON CONFLICT(account_id, day) DO UPDATE SET count = count + 1`, accountID, dayKey(t))
	return err
}

func (s *Store) HandleAvailable(handle string) (bool, error) {
	var n int
	err := s.db.QueryRow(`SELECT COUNT(*) FROM accounts WHERE handle = ?`, strings.ToLower(handle)).Scan(&n)
	return n == 0, err
}

func (s *Store) CreateAccount(a Account) (int64, error) {
	a.Handle = strings.ToLower(a.Handle)
	a.Email = strings.ToLower(strings.TrimSpace(a.Email))
	if a.CreatedAt.IsZero() {
		a.CreatedAt = time.Now().UTC()
	}
	if a.LastLoginAt.IsZero() {
		a.LastLoginAt = a.CreatedAt
	}
	var email any
	if a.Email != "" {
		email = a.Email
	}
	var gsub any
	if a.GoogleSub != "" {
		gsub = a.GoogleSub
	}
	res, err := s.db.Exec(`
INSERT INTO accounts(handle, address, key_blob_enc, email, password_hash, google_sub, created_at, last_login_at, drip_sent, drip_tx_hash, failed_logins, lockout_until)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, '', 0, '')`,
		a.Handle, a.Address, a.KeyBlobEnc, email, a.PasswordHash, gsub,
		a.CreatedAt.UTC().Format(time.RFC3339Nano),
		a.LastLoginAt.UTC().Format(time.RFC3339Nano),
	)
	if err != nil {
		msg := strings.ToLower(err.Error())
		if strings.Contains(msg, "unique") {
			switch {
			case strings.Contains(msg, "address"):
				return 0, ErrAddressTaken
			case strings.Contains(msg, "email"):
				return 0, ErrEmailTaken
			case strings.Contains(msg, "google_sub"):
				return 0, ErrGoogleTaken
			default:
				return 0, ErrHandleTaken
			}
		}
		return 0, err
	}
	id, _ := res.LastInsertId()
	return id, nil
}

func scanAccount(row *sql.Row) (Account, error) {
	var a Account
	var created, last, lock string
	var drip int
	var email, gsub sql.NullString
	err := row.Scan(&a.ID, &a.Handle, &a.Address, &a.KeyBlobEnc, &email, &a.PasswordHash, &gsub,
		&created, &last, &drip, &a.DripTxHash, &a.FailedLogins, &lock)
	if errors.Is(err, sql.ErrNoRows) {
		return Account{}, ErrNotFound
	}
	if err != nil {
		return Account{}, err
	}
	if email.Valid {
		a.Email = email.String
	}
	if gsub.Valid {
		a.GoogleSub = gsub.String
	}
	a.DripSent = drip != 0
	a.CreatedAt, _ = time.Parse(time.RFC3339Nano, created)
	a.LastLoginAt, _ = time.Parse(time.RFC3339Nano, last)
	if lock != "" {
		a.LockoutUntil, _ = time.Parse(time.RFC3339Nano, lock)
	}
	return a, nil
}

const accountCols = `id, handle, address, key_blob_enc, email, password_hash, google_sub, created_at, last_login_at, drip_sent, drip_tx_hash, failed_logins, lockout_until`

func (s *Store) GetByID(id int64) (Account, error) {
	return scanAccount(s.db.QueryRow(`SELECT `+accountCols+` FROM accounts WHERE id = ?`, id))
}

func (s *Store) GetByHandle(handle string) (Account, error) {
	return scanAccount(s.db.QueryRow(`SELECT `+accountCols+` FROM accounts WHERE handle = ?`, strings.ToLower(handle)))
}

func (s *Store) GetByEmail(email string) (Account, error) {
	return scanAccount(s.db.QueryRow(`SELECT `+accountCols+` FROM accounts WHERE email = ?`, strings.ToLower(strings.TrimSpace(email))))
}

func (s *Store) GetByAddress(address string) (Account, error) {
	return scanAccount(s.db.QueryRow(`SELECT `+accountCols+` FROM accounts WHERE address = ?`, address))
}

func (s *Store) GetByGoogleSub(sub string) (Account, error) {
	return scanAccount(s.db.QueryRow(`SELECT `+accountCols+` FROM accounts WHERE google_sub = ?`, sub))
}

func (s *Store) GetByHandleOrEmail(id string) (Account, error) {
	id = strings.ToLower(strings.TrimSpace(id))
	if strings.Contains(id, "@") {
		return s.GetByEmail(id)
	}
	return s.GetByHandle(id)
}

func (s *Store) SetPassword(accountID int64, hash string) error {
	_, err := s.db.Exec(`UPDATE accounts SET password_hash = ?, failed_logins = 0, lockout_until = '' WHERE id = ?`, hash, accountID)
	return err
}

func (s *Store) TouchLogin(accountID int64) error {
	_, err := s.db.Exec(`UPDATE accounts SET last_login_at = ?, failed_logins = 0, lockout_until = '' WHERE id = ?`,
		time.Now().UTC().Format(time.RFC3339Nano), accountID)
	return err
}

func (s *Store) RecordLoginFailure(accountID int64, lockoutUntil time.Time) error {
	lock := ""
	if !lockoutUntil.IsZero() {
		lock = lockoutUntil.UTC().Format(time.RFC3339Nano)
	}
	_, err := s.db.Exec(`UPDATE accounts SET failed_logins = failed_logins + 1, lockout_until = ? WHERE id = ?`, lock, accountID)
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

// DumpKeyBlobCiphertexts returns encrypted key blobs (encryption-at-rest tests).
func (s *Store) DumpKeyBlobCiphertexts() ([]string, error) {
	rows, err := s.db.Query(`SELECT key_blob_enc FROM accounts`)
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

// --- sessions ---

func (s *Store) CreateSession(id string, accountID int64, ttl time.Duration) (Session, error) {
	now := time.Now().UTC()
	exp := now.Add(ttl)
	_, err := s.db.Exec(`INSERT INTO sessions(id, account_id, expires_at, created_at) VALUES (?, ?, ?, ?)`,
		id, accountID, exp.Format(time.RFC3339Nano), now.Format(time.RFC3339Nano))
	if err != nil {
		return Session{}, err
	}
	return Session{ID: id, AccountID: accountID, ExpiresAt: exp, CreatedAt: now}, nil
}

func (s *Store) GetSession(id string) (Session, error) {
	var sess Session
	var exp, created string
	err := s.db.QueryRow(`SELECT id, account_id, expires_at, created_at FROM sessions WHERE id = ?`, id).
		Scan(&sess.ID, &sess.AccountID, &exp, &created)
	if errors.Is(err, sql.ErrNoRows) {
		return Session{}, ErrNotFound
	}
	if err != nil {
		return Session{}, err
	}
	sess.ExpiresAt, _ = time.Parse(time.RFC3339Nano, exp)
	sess.CreatedAt, _ = time.Parse(time.RFC3339Nano, created)
	if time.Now().After(sess.ExpiresAt) {
		_ = s.DeleteSession(id)
		return Session{}, ErrNotFound
	}
	return sess, nil
}

func (s *Store) DeleteSession(id string) error {
	_, err := s.db.Exec(`DELETE FROM sessions WHERE id = ?`, id)
	return err
}

// --- oauth state ---

func (s *Store) PutOAuthState(st OAuthState) error {
	_, err := s.db.Exec(`INSERT INTO oauth_states(state, code_verifier, nonce, expires_at) VALUES (?, ?, ?, ?)`,
		st.State, st.CodeVerifier, st.Nonce, st.ExpiresAt.UTC().Format(time.RFC3339Nano))
	return err
}

func (s *Store) TakeOAuthState(state string) (OAuthState, error) {
	var st OAuthState
	var exp string
	err := s.db.QueryRow(`SELECT state, code_verifier, nonce, expires_at FROM oauth_states WHERE state = ?`, state).
		Scan(&st.State, &st.CodeVerifier, &st.Nonce, &exp)
	if errors.Is(err, sql.ErrNoRows) {
		return OAuthState{}, ErrNotFound
	}
	if err != nil {
		return OAuthState{}, err
	}
	_, _ = s.db.Exec(`DELETE FROM oauth_states WHERE state = ?`, state)
	st.ExpiresAt, _ = time.Parse(time.RFC3339Nano, exp)
	if time.Now().After(st.ExpiresAt) {
		return OAuthState{}, ErrNotFound
	}
	return st, nil
}

// --- exchange codes ---

func (s *Store) PutExchangeCode(c ExchangeCode) error {
	ev := 0
	if c.EmailVerified {
		ev = 1
	}
	_, err := s.db.Exec(`INSERT INTO exchange_codes(code, google_sub, email, email_verified, account_id, expires_at, used) VALUES (?, ?, ?, ?, ?, ?, 0)`,
		c.Code, c.GoogleSub, c.Email, ev, c.AccountID, c.ExpiresAt.UTC().Format(time.RFC3339Nano))
	return err
}

func (s *Store) TakeExchangeCode(code string) (ExchangeCode, error) {
	var c ExchangeCode
	var exp string
	var ev, used int
	err := s.db.QueryRow(`SELECT code, google_sub, email, email_verified, account_id, expires_at, used FROM exchange_codes WHERE code = ?`, code).
		Scan(&c.Code, &c.GoogleSub, &c.Email, &ev, &c.AccountID, &exp, &used)
	if errors.Is(err, sql.ErrNoRows) {
		return ExchangeCode{}, ErrNotFound
	}
	if err != nil {
		return ExchangeCode{}, err
	}
	c.EmailVerified = ev != 0
	c.Used = used != 0
	c.ExpiresAt, _ = time.Parse(time.RFC3339Nano, exp)
	if c.Used || time.Now().After(c.ExpiresAt) {
		return ExchangeCode{}, ErrNotFound
	}
	res, err := s.db.Exec(`UPDATE exchange_codes SET used = 1 WHERE code = ? AND used = 0`, code)
	if err != nil {
		return ExchangeCode{}, err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ExchangeCode{}, ErrNotFound
	}
	return c, nil
}

// --- pending google signup ---

func (s *Store) PutPendingGoogle(p PendingGoogle) error {
	_, err := s.db.Exec(`INSERT INTO pending_google(session_id, google_sub, email, expires_at) VALUES (?, ?, ?, ?)`,
		p.SessionID, p.GoogleSub, p.Email, p.ExpiresAt.UTC().Format(time.RFC3339Nano))
	return err
}

// PeekPendingGoogle reads a pending Google session without consuming it, so a
// failed signup can be retried. Call DeletePendingGoogle once the account exists.
func (s *Store) PeekPendingGoogle(sessionID string) (PendingGoogle, error) {
	var p PendingGoogle
	var exp string
	err := s.db.QueryRow(`SELECT session_id, google_sub, email, expires_at FROM pending_google WHERE session_id = ?`, sessionID).
		Scan(&p.SessionID, &p.GoogleSub, &p.Email, &exp)
	if errors.Is(err, sql.ErrNoRows) {
		return PendingGoogle{}, ErrNotFound
	}
	if err != nil {
		return PendingGoogle{}, err
	}
	p.ExpiresAt, _ = time.Parse(time.RFC3339Nano, exp)
	if time.Now().After(p.ExpiresAt) {
		_, _ = s.db.Exec(`DELETE FROM pending_google WHERE session_id = ?`, sessionID)
		return PendingGoogle{}, ErrNotFound
	}
	return p, nil
}

// DeletePendingGoogle consumes a pending Google session.
func (s *Store) DeletePendingGoogle(sessionID string) error {
	_, err := s.db.Exec(`DELETE FROM pending_google WHERE session_id = ?`, sessionID)
	return err
}

// --- password reset ---

func HashToken(raw []byte) string {
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

func (s *Store) PutPasswordReset(tokenHash string, accountID int64, exp time.Time) error {
	_, err := s.db.Exec(`INSERT INTO password_resets(token_hash, account_id, expires_at, used) VALUES (?, ?, ?, 0)`,
		tokenHash, accountID, exp.UTC().Format(time.RFC3339Nano))
	return err
}

func (s *Store) TakePasswordReset(tokenHash string) (accountID int64, err error) {
	var exp string
	var used int
	err = s.db.QueryRow(`SELECT account_id, expires_at, used FROM password_resets WHERE token_hash = ?`, tokenHash).
		Scan(&accountID, &exp, &used)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, ErrNotFound
	}
	if err != nil {
		return 0, err
	}
	expires, _ := time.Parse(time.RFC3339Nano, exp)
	if used != 0 || time.Now().After(expires) {
		return 0, ErrNotFound
	}
	res, err := s.db.Exec(`UPDATE password_resets SET used = 1 WHERE token_hash = ? AND used = 0`, tokenHash)
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return 0, ErrNotFound
	}
	return accountID, nil
}
