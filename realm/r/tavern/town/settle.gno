package town

import (
	"chain/runtime"

	"gno.land/p/tavern/townmath"
)

// Settlement, daily events and the live leaderboard.
//
// Settling a tavern applies the game hours LastHour+1..now, at most the last
// townmath.MaxCatchUpHours (24) of them, split at game-day boundaries so each
// day uses its own event. A day's event comes from a per-day seed stored by
// the first mutating call of that day, in a fixed ring of the last SeedRing
// days (settlement reads at most the current and the previous day), so seed
// storage stays constant.

const (
	// DailyScoreCap is the most a tavern's season score can grow in one game day.
	DailyScoreCap int64 = 5000
	// TopN is the leaderboard length.
	TopN = 10
	// BarmaidStaffBps is the demand multiplier with a barmaid (10000 without).
	BarmaidStaffBps int64 = 12500
	// MaxSeats bounds the seats used in settlement.
	MaxSeats int64 = 50
	maxRep   int64 = 500
	// SeedRing is how many recent game days keep their seed.
	SeedRing = 4
)

// seedSlot holds one day's seed; Set tells an empty slot from day 0.
type seedSlot struct {
	Day  int64
	Seed uint64
	Set  bool
}

var (
	seeds    [SeedRing]seedSlot // slot day % SeedRing
	seeded   bool               // any seed stored yet
	lastSeed uint64             // most recently stored seed (valid when seeded)
	top      []townmath.Entry
)

// Settle settles owner's tavern up to the current game hour. Anyone may call
// it, including other realms; it only credits what the rules already owe.
func Settle(cur realm, owner string) {
	assertNoSend()
	assertNotPaused()
	t := mustTavern(owner)
	if t.Role == RoleFarm {
		// documented no-op for now: farm harvest arrives with farm settlement
		return
	}
	settleTavern(t)
}

// EventToday returns the event of the current game day, or the no-event
// value if no call has stored the day's seed yet. Read-only.
func EventToday() townmath.Event {
	return EventOnDay(CurrentGameHour() / 24)
}

// EventOnDay returns the event of a game day from its stored seed, or the
// no-event value if that day has no seed. Read-only.
func EventOnDay(day int64) townmath.Event {
	s, ok := DaySeed(day)
	if !ok {
		return noEvent()
	}
	return townmath.EventForDay(s, day)
}

// DaySeed returns the stored seed of a game day. Only the last SeedRing
// days that were touched keep a seed.
func DaySeed(day int64) (uint64, bool) {
	if day < 0 {
		return 0, false
	}
	sl := seeds[day%SeedRing]
	if !sl.Set || sl.Day != day {
		return 0, false
	}
	return sl.Seed, true
}

// LastSeed returns the seed the next new day seed chains from: the most
// recently stored day seed, or the deploy time before any day was seeded.
func LastSeed() uint64 {
	if !seeded {
		return uint64(genesisUnix)
	}
	return lastSeed
}

// Top returns a copy of the live leaderboard (at most TopN entries).
func Top() []townmath.Entry {
	out := make([]townmath.Entry, len(top))
	copy(out, top)
	return out
}

// NextSeasonScore returns the new season score for a tavern: the score from
// profit and reputation (negative profit counts as 0, reputation is clamped
// to 0..500), grown at most DailyScoreCap above the score the day started
// with, and never below the old score or 0.
func NextSeasonScore(oldScore, dayStartScore, seasonProfitCg, rep int64) int64 {
	if oldScore < 0 {
		oldScore = 0
	}
	if dayStartScore < 0 {
		dayStartScore = 0
	}
	if dayStartScore > oldScore {
		dayStartScore = oldScore
	}
	if seasonProfitCg < 0 {
		seasonProfitCg = 0
	}
	if rep < 0 {
		rep = 0
	}
	if rep > maxRep {
		rep = maxRep
	}
	raw := townmath.SeasonScore(seasonProfitCg, rep)
	if raw < 0 {
		raw = 0
	}
	s := townmath.CapGain(dayStartScore, raw, DailyScoreCap)
	if s < oldScore {
		return oldScore
	}
	return s
}

// settleTavern applies the elapsed game hours to t. Hours already settled,
// or a LastHour ahead of the clock, credit nothing.
func settleTavern(t *Tavern) {
	ensureDaySeed()
	touchMarket()
	now := CurrentGameHour()
	last := t.LastHour
	if last >= now {
		return
	}
	hours := now - last
	if hours > townmath.MaxCatchUpHours {
		hours = townmath.MaxCatchUpHours
	}
	marketCg := GoodPriceCg(GoodAle)
	staff := townmath.BpsOne
	if t.HasBarmaid {
		staff = BarmaidStaffBps
	}
	seats := t.Seats
	if seats < 0 {
		seats = 0
	}
	if seats > MaxSeats {
		seats = MaxSeats
	}
	profitDay := last / 24
	h := now - hours + 1
	// 24 hours span at most 2 game days; the bound is a safety net
	for i := 0; i < 3 && h <= now; i++ {
		day := h / 24
		end := day*24 + 23
		if end > now {
			end = now
		}
		if day != profitDay {
			t.ProfitTodayCg = 0
			t.ScoreDayStart = t.SeasonScore
			profitDay = day
		}
		ev := EventOnDay(day)
		profit := int64(0)
		if ev.TaxBps > 0 && t.LastTaxDay != day+1 && t.GoldCg > 0 {
			bps := ev.TaxBps
			if bps > townmath.BpsOne {
				bps = townmath.BpsOne
			}
			tax := townmath.MulBps(t.GoldCg, bps)
			t.GoldCg -= tax
			profit -= tax
			t.LastTaxDay = day + 1
		}
		out := townmath.SettleRange(int(h%24), end-h+1, townmath.SettleIn{
			PriceCg:  t.PriceCg,
			MarketCg: marketCg,
			Rep:      t.Rep,
			Stock:    t.Stock,
			Seats:    seats,
			EventBps: ev.BoostBps,
			StaffBps: staff,
		})
		t.GoldCg += out.RevenueCg
		t.Stock = out.StockLeft
		t.Rep = out.RepAfter
		profit += out.RevenueCg
		t.ProfitTodayCg += profit
		t.SeasonProfitCg += profit
		t.SeasonScore = NextSeasonScore(t.SeasonScore, t.ScoreDayStart, t.SeasonProfitCg, t.Rep)
		h = end + 1
	}
	t.LastHour = now
	reweigh(t, t.PriceCg) // settlement moves reputation
	submitScore(t)
}

// submitScore puts t's score on the leaderboard. The entry never falls
// (max of the listed and the new score) and only t's own entry changes.
func submitScore(t *Tavern) {
	owner := t.Owner.String()
	s := t.SeasonScore
	for i := 0; i < len(top); i++ { // len(top) <= TopN
		if top[i].Owner == owner && top[i].Score > s {
			s = top[i].Score
		}
	}
	if s <= 0 {
		return
	}
	top = townmath.UpdateTop(top, townmath.Entry{Owner: owner, Score: s}, TopN)
}

// ensureDaySeed stores the current game day's seed if no call has yet.
func ensureDaySeed() {
	day := CurrentGameHour() / 24 // never negative
	sl := seeds[day%SeedRing]
	if sl.Set && sl.Day >= day {
		// already seeded, or the slot holds a newer day (block time behind
		// it): never replace a newer seed, so a day's event cannot change
		return
	}
	s := townmath.Mix(LastSeed() ^ uint64(runtime.ChainHeight()))
	seeds[day%SeedRing] = seedSlot{Day: day, Seed: s, Set: true} // replaces an older day
	lastSeed = s
	seeded = true
}

func noEvent() townmath.Event {
	return townmath.Event{Kind: townmath.EventNone, BoostBps: townmath.BpsOne, GrainMulBps: townmath.BpsOne}
}

// mustTavern returns the stored tavern of owner (a pointer into state).
func mustTavern(owner string) *Tavern {
	v := taverns.Get(owner)
	if v == nil {
		panic("town: no tavern for this address")
	}
	return v.(*Tavern)
}
