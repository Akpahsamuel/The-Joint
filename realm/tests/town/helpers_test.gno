package town_test

import (
	"strings"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/p/nt/ufmt/v0"
	town "gno.land/r/tavern/town"
)

// Realm state persists across test functions in this package, so every test
// uses its own player addresses and restores any params it changes.

// abortsContains runs f and fails unless it panics with a message containing substr.
// The builtin revive keeps the caller set by testing.SetRealm (see docs/spikes/findings.md).
func abortsContains(t *testing.T, substr string, f func()) {
	t.Helper()
	r := revive(f)
	if r == nil {
		t.Fatalf("expected abort containing %q, got none", substr)
	}
	if !strings.Contains(ufmt.Sprintf("%v", r), substr) {
		t.Fatalf("abort %v lacks %q", r, substr)
	}
}

// user returns a test address. Call testing.SetRealm in the test body itself:
// the override is bound to the calling frame, so a helper that calls
// SetRealm loses it on return.
func user(name string) address {
	return testutils.TestAddress(name)
}

func sameTavern(a, b *town.Tavern) bool {
	return a.Owner == b.Owner && a.Name == b.Name && a.GoldCg == b.GoldCg &&
		a.Stock == b.Stock && a.PriceCg == b.PriceCg && a.Rep == b.Rep &&
		a.Seats == b.Seats && a.Inv == b.Inv && a.HasBarmaid == b.HasBarmaid &&
		a.HasNeon == b.HasNeon && a.LastHour == b.LastHour &&
		a.ProfitTodayCg == b.ProfitTodayCg && a.SeasonProfitCg == b.SeasonProfitCg &&
		a.SeasonScore == b.SeasonScore && a.LastTaxDay == b.LastTaxDay
}
