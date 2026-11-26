package googleoidc

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

// Default Google endpoints (overridable for tests / fake OIDC).
const (
	DefaultAuthURL  = "https://accounts.google.com/o/oauth2/v2/auth"
	DefaultTokenURL = "https://oauth2.googleapis.com/token"
	DefaultJWKSURL  = "https://www.googleapis.com/oauth2/v3/certs"
	DefaultIssuer   = "https://accounts.google.com"
)

type Config struct {
	ClientID     string
	ClientSecret string
	RedirectURL  string
	AuthURL      string
	TokenURL     string
	JWKSURL      string
	Issuer       string
	HTTPClient   *http.Client
}

type Client struct {
	cfg Config
	mu  sync.Mutex
	keys map[string]*rsa.PublicKey
	keysExp time.Time
}

func New(cfg Config) *Client {
	if cfg.AuthURL == "" {
		cfg.AuthURL = DefaultAuthURL
	}
	if cfg.TokenURL == "" {
		cfg.TokenURL = DefaultTokenURL
	}
	if cfg.JWKSURL == "" {
		cfg.JWKSURL = DefaultJWKSURL
	}
	if cfg.Issuer == "" {
		cfg.Issuer = DefaultIssuer
	}
	if cfg.HTTPClient == nil {
		cfg.HTTPClient = http.DefaultClient
	}
	return &Client{cfg: cfg, keys: map[string]*rsa.PublicKey{}}
}

func (c *Client) Enabled() bool { return c.cfg.ClientID != "" }

func RandomURLToken(n int) (string, error) {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

func PKCEChallenge(verifier string) string {
	sum := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

func (c *Client) AuthCodeURL(state, codeChallenge, nonce string) string {
	q := url.Values{}
	q.Set("client_id", c.cfg.ClientID)
	q.Set("redirect_uri", c.cfg.RedirectURL)
	q.Set("response_type", "code")
	q.Set("scope", "openid email profile")
	q.Set("state", state)
	q.Set("nonce", nonce)
	q.Set("code_challenge", codeChallenge)
	q.Set("code_challenge_method", "S256")
	q.Set("access_type", "online")
	q.Set("prompt", "select_account")
	return c.cfg.AuthURL + "?" + q.Encode()
}

type TokenResponse struct {
	IDToken     string `json:"id_token"`
	AccessToken string `json:"access_token"`
	TokenType   string `json:"token_type"`
	ExpiresIn   int    `json:"expires_in"`
}

func (c *Client) Exchange(ctx context.Context, code, codeVerifier string) (TokenResponse, error) {
	form := url.Values{}
	form.Set("code", code)
	form.Set("client_id", c.cfg.ClientID)
	form.Set("client_secret", c.cfg.ClientSecret)
	form.Set("redirect_uri", c.cfg.RedirectURL)
	form.Set("grant_type", "authorization_code")
	form.Set("code_verifier", codeVerifier)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.cfg.TokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return TokenResponse{}, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	res, err := c.cfg.HTTPClient.Do(req)
	if err != nil {
		return TokenResponse{}, err
	}
	defer res.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if res.StatusCode != http.StatusOK {
		return TokenResponse{}, fmt.Errorf("token endpoint status %d", res.StatusCode)
	}
	var tr TokenResponse
	if err := json.Unmarshal(body, &tr); err != nil {
		return TokenResponse{}, err
	}
	if tr.IDToken == "" {
		return TokenResponse{}, errors.New("missing id_token")
	}
	return tr, nil
}

type Claims struct {
	Sub           string
	Email         string
	EmailVerified bool
	Aud           string
	Iss           string
	Exp           int64
	Nonce         string
}

func (c *Client) VerifyIDToken(ctx context.Context, idToken, expectNonce string) (Claims, error) {
	parts := strings.Split(idToken, ".")
	if len(parts) != 3 {
		return Claims{}, errors.New("bad jwt")
	}
	hdrJSON, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return Claims{}, err
	}
	var hdr struct {
		Alg string `json:"alg"`
		Kid string `json:"kid"`
	}
	if err := json.Unmarshal(hdrJSON, &hdr); err != nil {
		return Claims{}, err
	}
	if hdr.Alg != "RS256" {
		return Claims{}, errors.New("unexpected alg")
	}
	pub, err := c.key(ctx, hdr.Kid)
	if err != nil {
		return Claims{}, err
	}
	sig, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return Claims{}, err
	}
	signed := parts[0] + "." + parts[1]
	sum := sha256.Sum256([]byte(signed))
	if err := rsa.VerifyPKCS1v15(pub, crypto.SHA256, sum[:], sig); err != nil {
		return Claims{}, errors.New("bad signature")
	}
	payload, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return Claims{}, err
	}
	var raw struct {
		Sub           string `json:"sub"`
		Email         string `json:"email"`
		EmailVerified any    `json:"email_verified"`
		Aud           any    `json:"aud"`
		Iss           string `json:"iss"`
		Exp           int64  `json:"exp"`
		Nonce         string `json:"nonce"`
	}
	if err := json.Unmarshal(payload, &raw); err != nil {
		return Claims{}, err
	}
	audOK := false
	switch v := raw.Aud.(type) {
	case string:
		audOK = v == c.cfg.ClientID
	case []any:
		for _, a := range v {
			if s, ok := a.(string); ok && s == c.cfg.ClientID {
				audOK = true
				break
			}
		}
	}
	if !audOK {
		return Claims{}, errors.New("bad audience")
	}
	if raw.Iss != c.cfg.Issuer && raw.Iss != "accounts.google.com" {
		// accept both issuer forms Google uses when DefaultIssuer is set;
		// for fake OIDC, Issuer must match exactly.
		if c.cfg.Issuer == DefaultIssuer {
			if raw.Iss != DefaultIssuer && raw.Iss != "accounts.google.com" {
				return Claims{}, errors.New("bad issuer")
			}
		} else if raw.Iss != c.cfg.Issuer {
			return Claims{}, errors.New("bad issuer")
		}
	}
	if raw.Exp < time.Now().Unix() {
		return Claims{}, errors.New("expired")
	}
	if expectNonce != "" && raw.Nonce != expectNonce {
		return Claims{}, errors.New("bad nonce")
	}
	verified := false
	switch v := raw.EmailVerified.(type) {
	case bool:
		verified = v
	case string:
		verified = v == "true"
	}
	if !verified {
		return Claims{}, errors.New("email not verified")
	}
	if raw.Sub == "" {
		return Claims{}, errors.New("missing sub")
	}
	return Claims{
		Sub:           raw.Sub,
		Email:         strings.ToLower(raw.Email),
		EmailVerified: true,
		Aud:           c.cfg.ClientID,
		Iss:           raw.Iss,
		Exp:           raw.Exp,
		Nonce:         raw.Nonce,
	}, nil
}

func (c *Client) key(ctx context.Context, kid string) (*rsa.PublicKey, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if time.Now().Before(c.keysExp) {
		if k, ok := c.keys[kid]; ok {
			return k, nil
		}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.cfg.JWKSURL, nil)
	if err != nil {
		return nil, err
	}
	res, err := c.cfg.HTTPClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("jwks status %d", res.StatusCode)
	}
	var doc struct {
		Keys []struct {
			Kid string `json:"kid"`
			Kty string `json:"kty"`
			N   string `json:"n"`
			E   string `json:"e"`
		} `json:"keys"`
	}
	if err := json.Unmarshal(body, &doc); err != nil {
		return nil, err
	}
	c.keys = map[string]*rsa.PublicKey{}
	for _, k := range doc.Keys {
		if k.Kty != "RSA" {
			continue
		}
		nb, err := base64.RawURLEncoding.DecodeString(k.N)
		if err != nil {
			continue
		}
		eb, err := base64.RawURLEncoding.DecodeString(k.E)
		if err != nil {
			continue
		}
		e := 0
		for _, b := range eb {
			e = e<<8 + int(b)
		}
		c.keys[k.Kid] = &rsa.PublicKey{N: new(big.Int).SetBytes(nb), E: e}
	}
	c.keysExp = time.Now().Add(1 * time.Hour)
	k, ok := c.keys[kid]
	if !ok {
		return nil, errors.New("unknown kid")
	}
	return k, nil
}
