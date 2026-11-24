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

// poolSlot is one snapshot of the town totals (a ring slot, or the totals
// now): pub count, total weight w and total price x weight pw.
type poolSlot struct {
	hour, pubs, w, pw int64
	set               bool
}

// poolView is what a settle reads: the town totals at the settle hour, the
// 24 ring slots and the pool params. Capture it right before the settle.
type poolView struct {
	slots       [24]poolSlot
	pubs, w, pw int64
	k              int
	scale          int64
}

func viewPool() poolView {
	var v poolView
	for i := int64(0); i < 24; i++ {
		h, p, w, pr, set := town.PoolSnapshot(i)
		v.slots[i] = poolSlot{hour: h, pubs: p, w: w, pw: pr, set: set}
	}
	v.pubs, _, v.w, _ = town.TownStats()
	v.pw = town.TownPriceWeight()
	v.k, v.scale = town.GetPoolParams()
	return v
}

// poolHourMilli is a pub's share of one hour's pool, in thousandths of a
// customer, from a snapshot s, written from the design formula: the pool for
// s.pubs pubs, scaled by the price factor of the weight-weighted average
// price (pw / w) against the reference price and by the day's event, split
// by weight.
func poolHourMilli(s poolSlot, weight int64, hod int, boostBps int64, k int, scale int64) int64 {
	if s.pubs <= 0 {
		return 0
	}
	pool := townmath.PoolCustomersMilli(hod, s.pubs, k, scale)
	avg := town.ReferencePriceCg // no weight: no elasticity (the share is 0 anyway)
	if s.w > 0 {
		avg = s.pw / s.w
	}
	pool = townmath.MulBps(pool, townmath.PriceFactorBps(avg, town.ReferencePriceCg))
	pool = townmath.MulBps(pool, boostBps)
	return townmath.PubShareMilli(pool, weight, s.w)
}

// expectMilli returns a pub's milli share for each hour from..now. Each
// hour uses the ring slot written for that exact hour, else the last known
// snapshot; the last known snapshot starts as the latest slot at or before
// from, or the totals if there is none. The settle first writes the totals
// into the slot of now (as the realm does).
func expectMilli(v poolView, weight, from, now int64) []int64 {
	slots := v.slots
	cur := poolSlot{hour: now, pubs: v.pubs, w: v.w, pw: v.pw, set: true}
	if i := now % 24; !slots[i].set || slots[i].hour <= now {
		slots[i] = cur
	}
	known := cur
	best := int64(-1)
	for j := 0; j < 24; j++ {
		if s := slots[j]; s.set && s.hour <= from && s.hour > best {
			best = s.hour
			known = s
		}
	}
	out := []int64{}
	for h := from; h <= now; h++ {
		s := slots[h%24]
		if !s.set || s.hour != h {
			s = known
		}
		known = s
		out = append(out, poolHourMilli(s, weight, int(h%24), town.EventOnDay(h/24).BoostBps, v.k, v.scale))
	}
	return out
}

// checkSettled asserts that after equals before settled for the last hours
// game hours up to after.LastHour (at most 3 day segments), with the pool
// demand of the view v captured right before the settle. Day events come
// from the realm (the settle stored the seeds it needed). It returns the milli
// share of each hour.
func checkSettled(t *testing.T, v poolView, before, after *town.Tavern, hours int64) []int64 {
	t.Helper()
	return checkSettledBonus(t, v, before, after, hours, nil)
}

// settledWant is what a settle must produce (see expectSettled).
type settledWant struct {
	gold, stock, rep, carry, today, dayStart, season, score, taxDay int64
	dem, milli                                                    []int64
}

// expectSettled computes the settle of before for the last hours game hours
// up to now, with the pool view v and bonus[i] extra customers in hour
// now-hours+1+i, added after the carry step (nil: none).
func expectSettled(t *testing.T, v poolView, before *town.Tavern, hours, now int64, bonus []int64) settledWant {
	t.Helper()
	from := now - hours + 1
	milli := expectMilli(v, before.Weight, from, now)
	carry := before.Carry
	dem := make([]int64, len(milli))
	for i := 0; i < len(milli); i++ {
		dem[i], carry = townmath.CarryDemand(milli[i], carry)
		if bonus != nil {
			dem[i] += bonus[i]
		}
	}
	seats := before.Seats
	if seats < 0 {
		seats = 0
	}
	if seats > town.MaxSeats {
		seats = town.MaxSeats
	}
	gold, stock, rep := before.GoldCg, before.Stock, before.Rep
	today, dayStart := before.ProfitTodayCg, before.ScoreDayStart
	season, score, taxDay := before.SeasonProfitCg, before.SeasonScore, before.LastTaxDay
	profitDay := before.LastHour / 24
	h := from
	idx := int64(0)
	for seg := 0; seg < 3 && h <= now; seg++ {
		day := h / 24
		end := day*24 + 23
		if end > now {
			end = now
		}
		if day != profitDay {
			today = 0
			dayStart = score
			profitDay = day
		}
		ev := town.EventOnDay(day)
		profit := int64(0)
		if ev.TaxBps > 0 && taxDay != day+1 && gold > 0 {
			tax := townmath.MulBps(gold, ev.TaxBps)
			gold -= tax
			profit -= tax
			taxDay = day + 1
		}
		n := end - h + 1
		out := townmath.SettleRangeDemand(dem[idx:idx+n], townmath.SettleIn{
			PriceCg: before.PriceCg, Rep: rep, Stock: stock, Seats: seats,
		})
		if out.HoursApplied != n {
			t.Fatalf("expected %d hours applied, got %d", n, out.HoursApplied)
		}
		gold += out.RevenueCg
		stock = out.StockLeft
		rep = out.RepAfter
		profit += out.RevenueCg
		today += profit
		season += profit
		score = town.NextSeasonScore(score, dayStart, season, rep)
		idx += n
		h = end + 1
	}
	if h <= now {
		t.Fatalf("setup: %d hours span more than 3 game days", hours)
	}
	return settledWant{gold: gold, stock: stock, rep: rep, carry: carry, today: today, dayStart: dayStart,
		season: season, score: score, taxDay: taxDay, dem: dem, milli: milli}
}

// checkSettledBonus is checkSettled with bonus[i] extra customers in the
// i-th settled hour, added after the carry step (nil: none).
func checkSettledBonus(t *testing.T, v poolView, before, after *town.Tavern, hours int64, bonus []int64) []int64 {
	t.Helper()
	w := expectSettled(t, v, before, hours, after.LastHour, bonus)
	if after.GoldCg != w.gold || after.Stock != w.stock || after.Rep != w.rep || after.Carry != w.carry ||
		after.ProfitTodayCg != w.today || after.SeasonProfitCg != w.season ||
		after.SeasonScore != w.score || after.ScoreDayStart != w.dayStart || after.LastTaxDay != w.taxDay {
		t.Fatalf("settled tavern = %+v\nwant gold %d stock %d rep %d carry %d today %d season %d score %d dayStart %d taxDay %d (demand %v)",
			*after, w.gold, w.stock, w.rep, w.carry, w.today, w.season, w.score, w.dayStart, w.taxDay, w.dem)
	}
	if after.PriceCg != before.PriceCg || after.Inv != before.Inv || after.Seats != before.Seats ||
		after.HasBarmaid != before.HasBarmaid || after.Owner != before.Owner || after.Name != before.Name {
		t.Fatalf("settle changed a field it must not: %+v -> %+v", *before, *after)
	}
	if after.Weight != expectWeight(after.PriceCg, after.Rep, after.Seats, after.HasBarmaid) {
		t.Fatalf("weight %d not recomputed after settle", after.Weight)
	}
	return w.milli
}

// sumOf adds up a slice.
func sumOf(xs []int64) int64 {
	s := int64(0)
	for i := 0; i < len(xs); i++ {
		s += xs[i]
	}
	return s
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
