package drip

import (
	"encoding/hex"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/gnolang/gno/gno.land/pkg/gnoclient"
	"github.com/gnolang/gno/gno.land/pkg/gnoland/ugnot"
	rpcclient "github.com/gnolang/gno/tm2/pkg/bft/rpc/client"
	"github.com/gnolang/gno/tm2/pkg/crypto"
	"github.com/gnolang/gno/tm2/pkg/crypto/keys"
	"github.com/gnolang/gno/tm2/pkg/crypto/secp256k1"
	"github.com/gnolang/gno/tm2/pkg/sdk/bank"
	"github.com/gnolang/gno/tm2/pkg/std"
)

// ReadTimeout bounds one balance read against the chain.
const ReadTimeout = 10 * time.Second

var (
	ErrBelowFloor = errors.New("funder balance below floor; drip paused")
	ErrSendFailed = errors.New("drip send failed")
)

// Funder sends starter GNOT and reads balances. Never log the mnemonic.
type Funder struct {
	client      *gnoclient.Client
	reader      *gnoclient.Client // balance reads only, with a short timeout
	chainID     string
	floorUgnot  int64
	amountUgnot int64
	from        crypto.Address
}

type Options struct {
	RPCURL      string
	ChainID     string
	Mnemonic    string
	FloorUgnot  int64
	AmountUgnot int64
}

// hexKeyRE matches a raw 32-byte private key written as 64 hex characters (optional 0x prefix).
var hexKeyRE = regexp.MustCompile(`^(0x)?[0-9a-fA-F]{64}$`)

// funderSigner accepts either a BIP39 mnemonic or a raw 32-byte hex private key (testnet convenience).
// The secret is never logged or returned in an error.
func funderSigner(secret, chainID string) (gnoclient.Signer, error) {
	secret = strings.TrimSpace(secret)
	if !hexKeyRE.MatchString(secret) {
		return gnoclient.SignerFromBip39(secret, chainID, "", 0, 0)
	}
	raw, err := hex.DecodeString(strings.TrimPrefix(secret, "0x"))
	if err != nil || len(raw) != 32 {
		return nil, errors.New("invalid hex private key")
	}
	var pk secp256k1.PrivKeySecp256k1
	copy(pk[:], raw)
	const name, pass = "funder", "funder-in-memory"
	kb := keys.NewInMemory()
	if err := kb.ImportPrivKey(name, pk, pass); err != nil {
		return nil, errors.New("cannot load hex private key")
	}
	return gnoclient.SignerFromKeybase{Keybase: kb, Account: name, Password: pass, ChainID: chainID}, nil
}

func NewFunder(opt Options) (*Funder, error) {
	if strings.TrimSpace(opt.Mnemonic) == "" {
		return nil, errors.New("missing funder mnemonic")
	}
	signer, err := funderSigner(opt.Mnemonic, opt.ChainID)
	if err != nil {
		return nil, fmt.Errorf("funder signer: %w", err)
	}
	info, err := signer.Info()
	if err != nil {
		return nil, err
	}
	rpc, err := rpcclient.NewHTTPClient(opt.RPCURL)
	if err != nil {
		return nil, err
	}
	// Balance reads give up quickly when the chain is slow, so the app is never left waiting a minute.
	// Sends keep the client's default timeout: a send cut short could still land on chain.
	readRPC, err := rpcclient.NewHTTPClient(opt.RPCURL, rpcclient.WithRequestTimeout(ReadTimeout))
	if err != nil {
		return nil, err
	}
	return &Funder{
		client:      &gnoclient.Client{Signer: signer, RPCClient: rpc},
		reader:      &gnoclient.Client{RPCClient: readRPC},
		chainID:     opt.ChainID,
		floorUgnot:  opt.FloorUgnot,
		amountUgnot: opt.AmountUgnot,
		from:        info.GetAddress(),
	}, nil
}

func (f *Funder) Address() string {
	return crypto.AddressToBech32(f.from)
}

func (f *Funder) BalanceUgnot(addr string) (int64, error) {
	a, err := crypto.AddressFromBech32(addr)
	if err != nil {
		return 0, err
	}
	coins, _, err := f.reader.QueryBalance(a)
	if err == nil {
		return coins.AmountOf(ugnot.Denom), nil
	}
	// Fall back to the account's gas-denom coins (unknown / empty balance -> 0).
	acc, _, aerr := f.reader.QueryAccount(a)
	if aerr != nil {
		if strings.Contains(err.Error(), "unknown") || strings.Contains(aerr.Error(), "unknown") {
			return 0, nil
		}
		return 0, err
	}
	return acc.GetCoins().AmountOf(ugnot.Denom), nil
}

func (f *Funder) FunderBalanceUgnot() (int64, error) {
	return f.BalanceUgnot(f.Address())
}

// SendDrip transfers AmountUgnot to toAddr after checking the floor.
// Returns the tx hash on success.
func (f *Funder) SendDrip(toAddr string) (string, error) {
	bal, err := f.FunderBalanceUgnot()
	if err != nil {
		return "", err
	}
	if bal < f.floorUgnot {
		return "", ErrBelowFloor
	}
	to, err := crypto.AddressFromBech32(toAddr)
	if err != nil {
		return "", err
	}
	msg := bank.NewMsgSend(f.from, to, std.NewCoins(std.NewCoin(ugnot.Denom, f.amountUgnot)))
	// gas: bank send is cheap; 1 ugnot per 1000 gas -> fee matches wanted/1000
	const gasWanted int64 = 2_000_000
	cfg := gnoclient.BaseTxCfg{
		GasWanted: gasWanted,
		GasFee:    fmt.Sprintf("%dugnot", gasWanted/1000),
		Memo:      "the-joint-starter-drip",
	}
	res, err := f.client.Send(cfg, msg)
	if err != nil {
		return "", fmt.Errorf("%w: %v", ErrSendFailed, err)
	}
	if res == nil {
		return "", ErrSendFailed
	}
	if res.CheckTx.Error != nil {
		return "", fmt.Errorf("%w: check: %v", ErrSendFailed, res.CheckTx.Error)
	}
	if res.DeliverTx.Error != nil {
		return "", fmt.Errorf("%w: deliver: %v", ErrSendFailed, res.DeliverTx.Error)
	}
	return hex.EncodeToString(res.Hash), nil
}

// ValidateBech32Address checks a g1... address.
func ValidateBech32Address(addr string) error {
	if !strings.HasPrefix(addr, "g1") {
		return errors.New("address must be bech32 g1...")
	}
	_, err := crypto.AddressFromBech32(addr)
	return err
}
