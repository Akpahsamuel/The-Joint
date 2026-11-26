package drip

import (
	"encoding/hex"
	"errors"
	"fmt"
	"strings"

	"github.com/gnolang/gno/gno.land/pkg/gnoclient"
	"github.com/gnolang/gno/gno.land/pkg/gnoland/ugnot"
	rpcclient "github.com/gnolang/gno/tm2/pkg/bft/rpc/client"
	"github.com/gnolang/gno/tm2/pkg/crypto"
	"github.com/gnolang/gno/tm2/pkg/sdk/bank"
	"github.com/gnolang/gno/tm2/pkg/std"
)

var (
	ErrBelowFloor = errors.New("funder balance below floor; drip paused")
	ErrSendFailed = errors.New("drip send failed")
)

// Funder sends starter GNOT and reads balances. Never log the mnemonic.
type Funder struct {
	client *gnoclient.Client
	chainID string
	floorUgnot int64
	amountUgnot int64
	from crypto.Address
}

type Options struct {
	RPCURL         string
	ChainID        string
	Mnemonic       string
	FloorUgnot     int64
	AmountUgnot    int64
}

func NewFunder(opt Options) (*Funder, error) {
	if strings.TrimSpace(opt.Mnemonic) == "" {
		return nil, errors.New("missing funder mnemonic")
	}
	signer, err := gnoclient.SignerFromBip39(opt.Mnemonic, opt.ChainID, "", 0, 0)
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
	return &Funder{
		client: &gnoclient.Client{Signer: signer, RPCClient: rpc},
		chainID: opt.ChainID,
		floorUgnot: opt.FloorUgnot,
		amountUgnot: opt.AmountUgnot,
		from: info.GetAddress(),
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
	coins, _, err := f.client.QueryBalance(a)
	if err == nil {
		return coins.AmountOf(ugnot.Denom), nil
	}
	// Fall back to the account's gas-denom coins (unknown / empty balance -> 0).
	acc, _, aerr := f.client.QueryAccount(a)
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
		Memo:      "tavern-town-starter-drip",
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
