package town_test

import (
	"strings"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/p/nt/ufmt/v0"
	"gno.land/p/tavern/townmath"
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
		a.SeasonScore == b.SeasonScore && a.LastTaxDay == b.LastTaxDay &&
		a.ScoreDayStart == b.ScoreDayStart
}

// hourUnix returns the block time (unix seconds) at which game hour h starts,
// from the current clock anchor. Valid for h >= the hour base.
func hourUnix(h int64) int64 {
	base, anchor := town.GameClock()
	return anchor + (h-base)*town.GetParams().SecondsPerGameHour
}

// nextHourOfDay returns the first game hour >= from whose hour of day is hod.
func nextHourOfDay(from int64, hod int64) int64 {
	return from + ((hod-from%24)%24+24)%24
}

// checkSettled asserts that after equals before settled for hours game hours
// starting at hour of day startHod, all inside the game day of after.LastHour,
// with the given staff multiplier. It reads the market price and the day's
// event from the realm (both are unchanged by the settle that just ran).
func checkSettled(t *testing.T, before, after *town.Tavern, startHod int, hours, staffBps int64) {
	t.Helper()
	day := after.LastHour / 24
	ev := town.EventOnDay(day)
	in := townmath.SettleIn{
		PriceCg:  before.PriceCg,
		MarketCg: town.GoodPriceCg(town.GoodAle),
		Rep:      before.Rep,
		Stock:    before.Stock,
		Seats:    before.Seats,
		EventBps: ev.BoostBps,
		StaffBps: staffBps,
	}
	out := townmath.SettleRange(startHod, hours, in)
	gold := before.GoldCg
	profit := int64(0)
	taxDay := before.LastTaxDay
	if ev.TaxBps > 0 && before.LastTaxDay != day+1 {
		tax := townmath.MulBps(gold, ev.TaxBps)
		gold -= tax
		profit -= tax
		taxDay = day + 1
	}
	gold += out.RevenueCg
	profit += out.RevenueCg
	today := profit
	dayStart := before.SeasonScore
	if before.LastHour/24 == day {
		today += before.ProfitTodayCg
		dayStart = before.ScoreDayStart
	}
	season := before.SeasonProfitCg + profit
	score := town.NextSeasonScore(before.SeasonScore, dayStart, season, out.RepAfter)
	if out.HoursApplied != hours && hours <= townmath.MaxCatchUpHours {
		t.Fatalf("expected %d hours applied, got %d", hours, out.HoursApplied)
	}
	if after.GoldCg != gold || after.Stock != out.StockLeft || after.Rep != out.RepAfter ||
		after.ProfitTodayCg != today || after.SeasonProfitCg != season ||
		after.SeasonScore != score || after.ScoreDayStart != dayStart || after.LastTaxDay != taxDay {
		t.Fatalf("settled tavern = %+v\nwant gold %d stock %d rep %d today %d season %d score %d dayStart %d taxDay %d (event %+v)",
			*after, gold, out.StockLeft, out.RepAfter, today, season, score, dayStart, taxDay, ev)
	}
	if after.PriceCg != before.PriceCg || after.Inv != before.Inv || after.Seats != before.Seats ||
		after.HasBarmaid != before.HasBarmaid || after.Owner != before.Owner || after.Name != before.Name {
		t.Fatalf("settle changed a field it must not: %+v -> %+v", *before, *after)
	}
}

// inTop returns the leaderboard score of owner and whether owner is listed.
func inTop(owner address) (int64, bool) {
	top := town.Top()
	for i := 0; i < len(top); i++ {
		if top[i].Owner == owner.String() {
			return top[i].Score, true
		}
	}
	return 0, false
}
