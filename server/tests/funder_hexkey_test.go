package tests

import (
	"crypto/rand"
	"encoding/hex"
	"testing"

	"github.com/gnolang/gno/tm2/pkg/crypto/secp256k1"

	"thejoint/server/internal/drip"
)

// A funder may be configured with a raw 32-byte hex private key as well as a mnemonic.
func TestFunderAcceptsHexPrivateKey(t *testing.T) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		t.Fatal(err)
	}
	var pk secp256k1.PrivKeySecp256k1
	copy(pk[:], raw)
	want := pk.PubKey().Address().String()

	for _, secret := range []string{hex.EncodeToString(raw), "0x" + hex.EncodeToString(raw)} {
		f, err := drip.NewFunder(drip.Options{
			RPCURL: "http://127.0.0.1:1", ChainID: "dev", Mnemonic: secret,
			FloorUgnot: 1, AmountUgnot: 1,
		})
		if err != nil {
			t.Fatalf("NewFunder with hex key: %v", err)
		}
		if got := f.Address(); got != want {
			t.Fatalf("funder address %s, want %s", got, want)
		}
	}
}

func TestFunderRejectsBadSecretWithoutLeakingIt(t *testing.T) {
	bad := "not a mnemonic and not a key zzzzzzzzzzzzzzzzzzzzzzzz"
	_, err := drip.NewFunder(drip.Options{RPCURL: "http://127.0.0.1:1", ChainID: "dev", Mnemonic: bad})
	if err == nil {
		t.Fatal("expected an error")
	}
	if contains(err.Error(), "zzzzzzzz") {
		t.Fatalf("error leaks the secret: %v", err)
	}
}

func contains(s, sub string) bool {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}
