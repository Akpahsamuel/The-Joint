package tests

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"taverntown/server/internal/drip"

	"github.com/gnolang/gno/gno.land/pkg/gnoclient"
	"github.com/gnolang/gno/tm2/pkg/crypto"
	"github.com/gnolang/gno/tm2/pkg/crypto/bip39"
)

// TestDripOnLocalGnodev starts a throwaway gnodev, funds a throwaway funder,
// drips to a new address, and checks the balance on chain.
func TestDripOnLocalGnodev(t *testing.T) {
	if _, err := exec.LookPath("gnodev"); err != nil {
		t.Skip("gnodev not on PATH")
	}
	exportPath := os.Getenv("PATH")
	if home := os.Getenv("HOME"); home != "" {
		os.Setenv("PATH", home+"/.gno/bin:"+exportPath)
		os.Setenv("GNOROOT", home+"/.gno/src/gno")
	}

	funderMnemonic := mustMnemonic(t)
	playerMnemonic := mustMnemonic(t)
	funderAddr := addrOf(t, funderMnemonic)
	playerAddr := addrOf(t, playerMnemonic)

	dir := t.TempDir()
	ws := filepath.Join(dir, "ws")
	_ = os.MkdirAll(ws, 0o755)
	_ = os.WriteFile(filepath.Join(ws, "gnowork.toml"), nil, 0o644)

	// Unique port avoids clashes with leftover local chains.
	rpc := fmt.Sprintf("127.0.0.1:%d", 27000+int(time.Now().UnixNano()%1000))
	cmd := exec.Command("gnodev", "local",
		"-C", ws,
		"-root", os.Getenv("GNOROOT"),
		"-no-web", "-no-watch",
		"-chain-id", "dev",
		"-node-rpc-listener", rpc,
		"-add-account", fmt.Sprintf("%s=10000000000ugnot", funderAddr),
	)
	cmd.Env = append(os.Environ(), "PATH="+os.Getenv("PATH"), "GNOROOT="+os.Getenv("GNOROOT"))
	logPath := filepath.Join(dir, "gnodev.log")
	logF, err := os.Create(logPath)
	if err != nil {
		t.Fatal(err)
	}
	cmd.Stdout = logF
	cmd.Stderr = logF
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() {
		_ = cmd.Process.Kill()
		_, _ = cmd.Process.Wait()
		_ = logF.Close()
		// scrub any accidental mnemonic strings from log (should be none)
		b, _ := os.ReadFile(logPath)
		s := string(b)
		for _, m := range []string{funderMnemonic, playerMnemonic} {
			if m != "" && strings.Contains(s, m) {
				t.Errorf("mnemonic appeared in gnodev log")
			}
		}
	}()

	ready := false
	for i := 0; i < 60; i++ {
		if exec.Command("curl", "-sf", "http://"+rpc+"/status").Run() == nil {
			ready = true
			break
		}
		time.Sleep(time.Second)
	}
	if !ready {
		t.Fatalf("gnodev not ready; see %s", logPath)
	}

	f, err := drip.NewFunder(drip.Options{
		RPCURL:      rpc,
		ChainID:     "dev",
		Mnemonic:    funderMnemonic,
		FloorUgnot:  1_000_000,
		AmountUgnot: 1_000_000,
	})
	if err != nil {
		t.Fatal(err)
	}
	if f.Address() != funderAddr {
		t.Fatalf("funder addr mismatch")
	}
	var fbal int64
	for i := 0; i < 30; i++ {
		fbal, err = f.FunderBalanceUgnot()
		if err == nil && fbal >= 1_000_000 {
			break
		}
		time.Sleep(500 * time.Millisecond)
	}
	if fbal < 1_000_000 {
		t.Fatalf("funder not funded on local chain: bal=%d err=%v", fbal, err)
	}
	hash, err := f.SendDrip(playerAddr)
	if err != nil {
		t.Fatalf("SendDrip: %v", err)
	}
	if hash == "" {
		t.Fatal("empty hash")
	}
	var bal int64
	for i := 0; i < 20; i++ {
		bal, err = f.BalanceUgnot(playerAddr)
		if err == nil && bal >= 1_000_000 {
			break
		}
		time.Sleep(500 * time.Millisecond)
	}
	if bal < 1_000_000 {
		t.Fatalf("player balance %d after drip (err=%v)", bal, err)
	}
}

func mustMnemonic(t *testing.T) string {
	t.Helper()
	ent, err := bip39.NewEntropy(128)
	if err != nil {
		t.Fatal(err)
	}
	m, err := bip39.NewMnemonic(ent)
	if err != nil {
		t.Fatal(err)
	}
	return m
}

func addrOf(t *testing.T, mnemonic string) string {
	t.Helper()
	signer, err := gnoclient.SignerFromBip39(mnemonic, "dev", "", 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	info, err := signer.Info()
	if err != nil {
		t.Fatal(err)
	}
	return crypto.AddressToBech32(info.GetAddress())
}
