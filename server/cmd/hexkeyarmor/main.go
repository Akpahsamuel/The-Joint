// Command hexkeyarmor turns a raw 32-byte secp256k1 private key (64 hex characters in a file) into an
// encrypted gnokey armor file, so `gnokey import` can load it and the shell deploy scripts keep working.
// TESTNET helper. It never prints the key; it prints only the derived public address.
//
//	HEXKEY_PASSPHRASE=<passphrase> hexkeyarmor -in key.hex -out key.armor
package main

import (
	"encoding/hex"
	"flag"
	"fmt"
	"os"
	"strings"

	"github.com/gnolang/gno/tm2/pkg/crypto/keys/armor"
	"github.com/gnolang/gno/tm2/pkg/crypto/secp256k1"
)

func main() {
	in := flag.String("in", "", "file holding the private key as 64 hex characters")
	out := flag.String("out", "", "output file for the encrypted armor (mode 0600)")
	flag.Parse()
	pass := os.Getenv("HEXKEY_PASSPHRASE")
	if *in == "" || *out == "" || len(pass) < 8 {
		fmt.Fprintln(os.Stderr, "usage: HEXKEY_PASSPHRASE=<8+ chars> hexkeyarmor -in <hexfile> -out <armorfile>")
		os.Exit(2)
	}
	raw, err := os.ReadFile(*in)
	if err != nil {
		fmt.Fprintln(os.Stderr, "cannot read input file")
		os.Exit(1)
	}
	s := strings.TrimPrefix(strings.TrimSpace(string(raw)), "0x")
	b, err := hex.DecodeString(s)
	if err != nil || len(b) != 32 {
		fmt.Fprintln(os.Stderr, "input is not a 32-byte hex private key")
		os.Exit(1)
	}
	var pk secp256k1.PrivKeySecp256k1
	copy(pk[:], b)
	for i := range b {
		b[i] = 0
	}
	if err := os.WriteFile(*out, []byte(armor.EncryptArmorPrivKey(pk, pass)), 0o600); err != nil {
		fmt.Fprintln(os.Stderr, "cannot write output file")
		os.Exit(1)
	}
	fmt.Println(pk.PubKey().Address().String())
}
