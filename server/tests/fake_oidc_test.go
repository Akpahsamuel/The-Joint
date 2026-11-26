package tests

import (
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"time"
)

// fakeOIDC is a minimal OIDC provider for tests (JWKS + token endpoint).
type fakeOIDC struct {
	mu       sync.Mutex
	priv     *rsa.PrivateKey
	kid      string
	clientID string
	secret   string
	codes    map[string]codeRec
	server   *httptest.Server
}

type codeRec struct {
	Sub           string
	Email         string
	EmailVerified bool
	Nonce         string
	VerifierHash  string // S256 of code_verifier
	ExpOffset     time.Duration
	BadSig        bool
	Aud           string
	Iss           string
}

func newFakeOIDC(t testingTB, clientID, secret string) *fakeOIDC {
	priv, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	f := &fakeOIDC{
		priv:     priv,
		kid:      "test-kid",
		clientID: clientID,
		secret:   secret,
		codes:    map[string]codeRec{},
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/.well-known/jwks.json", f.handleJWKS)
	mux.HandleFunc("/token", f.handleToken)
	f.server = httptest.NewServer(mux)
	t.Cleanup(f.Close)
	return f
}

type testingTB interface {
	Fatal(args ...any)
	Cleanup(func())
}

func (f *fakeOIDC) Close() { f.server.Close() }

func (f *fakeOIDC) AuthURL() string  { return f.server.URL + "/auth" }
func (f *fakeOIDC) TokenURL() string { return f.server.URL + "/token" }
func (f *fakeOIDC) JWKSURL() string  { return f.server.URL + "/.well-known/jwks.json" }
func (f *fakeOIDC) Issuer() string   { return f.server.URL }

func (f *fakeOIDC) handleJWKS(w http.ResponseWriter, r *http.Request) {
	n := f.priv.N.Bytes()
	e := make([]byte, 4)
	binary.BigEndian.PutUint32(e, uint32(f.priv.E))
	for len(e) > 1 && e[0] == 0 {
		e = e[1:]
	}
	_ = json.NewEncoder(w).Encode(map[string]any{
		"keys": []map[string]string{{
			"kty": "RSA", "kid": f.kid, "alg": "RS256", "use": "sig",
			"n": base64.RawURLEncoding.EncodeToString(n),
			"e": base64.RawURLEncoding.EncodeToString(e),
		}},
	})
}

func (f *fakeOIDC) IssueCode(rec codeRec) string {
	f.mu.Lock()
	defer f.mu.Unlock()
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	code := base64.RawURLEncoding.EncodeToString(b)
	f.codes[code] = rec
	return code
}

func (f *fakeOIDC) handleToken(w http.ResponseWriter, r *http.Request) {
	_ = r.ParseForm()
	if r.Form.Get("client_secret") != f.secret {
		http.Error(w, "bad secret", 401)
		return
	}
	code := r.Form.Get("code")
	verifier := r.Form.Get("code_verifier")
	f.mu.Lock()
	rec, ok := f.codes[code]
	if ok {
		delete(f.codes, code)
	}
	f.mu.Unlock()
	if !ok {
		http.Error(w, "bad code", 400)
		return
	}
	sum := sha256.Sum256([]byte(verifier))
	chal := base64.RawURLEncoding.EncodeToString(sum[:])
	if rec.VerifierHash != "" && rec.VerifierHash != chal {
		http.Error(w, "pkce mismatch", 400)
		return
	}
	aud := rec.Aud
	if aud == "" {
		aud = f.clientID
	}
	iss := rec.Iss
	if iss == "" {
		iss = f.Issuer()
	}
	expOff := rec.ExpOffset
	if expOff == 0 {
		expOff = time.Hour
	}
	idTok, err := f.signIDToken(rec, aud, iss, expOff)
	if err != nil {
		http.Error(w, "sign", 500)
		return
	}
	_ = json.NewEncoder(w).Encode(map[string]any{
		"id_token":     idTok,
		"access_token": "access",
		"token_type":   "Bearer",
		"expires_in":   3600,
	})
}

func (f *fakeOIDC) signIDToken(rec codeRec, aud, iss string, expOff time.Duration) (string, error) {
	hdr := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"RS256","kid":"` + f.kid + `","typ":"JWT"}`))
	claims := map[string]any{
		"sub":            rec.Sub,
		"email":          rec.Email,
		"email_verified": rec.EmailVerified,
		"aud":            aud,
		"iss":            iss,
		"exp":            time.Now().Add(expOff).Unix(),
		"iat":            time.Now().Unix(),
		"nonce":          rec.Nonce,
	}
	payload, _ := json.Marshal(claims)
	pl := base64.RawURLEncoding.EncodeToString(payload)
	signed := hdr + "." + pl
	sum := sha256.Sum256([]byte(signed))
	sig, err := rsa.SignPKCS1v15(rand.Reader, f.priv, crypto.SHA256, sum[:])
	if err != nil {
		return "", err
	}
	if rec.BadSig {
		sig[0] ^= 0xff
	}
	return signed + "." + base64.RawURLEncoding.EncodeToString(sig), nil
}

func pkceS256(verifier string) string {
	sum := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}
