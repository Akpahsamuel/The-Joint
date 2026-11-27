package town_test

import (
	"chain/runtime"
	"testing"
	"time"

	"gno.land/p/joint/townmath"
	town "gno.land/r/joint/town"
)

// Every test here switches the clock to 10 s per game hour at a time after
// the current anchor (so hour boundaries are known) and restores 60 at the end.
// SetRealm and SetContext stay in the test bodies (frame-bound overrides).

func TestSettleCreditsSales(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour(), 18)
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)

	o := user("settle-sales")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Sales Inn")
	before := town.GetTavern(o.String())

	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+2), 0)
	testing.SetContext(ctx)
	v := viewPool()
	town.Settle(cross(cur), o.String())
	after := town.GetTavern(o.String())
	if after.LastHour != h+2 {
		t.Fatalf("LastHour = %d, want %d", after.LastHour, h+2)
	}
	checkSettled(t, v, before, after, 2)
	if after.GoldCg == before.GoldCg && town.EventOnDay(h/24).TaxBps == 0 {
		t.Fatalf("two evening hours sold nothing")
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestSettleAbandoned(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	// created at hour of day 7, so 1000 hours later is hour of day 23 and the
	// last 24 hours are exactly one game day (hours 0..23).
	h := nextHourOfDay(town.CurrentGameHour(), 7)
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)

	o := user("settle-abandoned")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Ghost Inn")
	before := town.GetTavern(o.String())

	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+1000), 0)
	testing.SetContext(ctx)
	v := viewPool()
	town.Settle(cross(cur), o.String())
	after := town.GetTavern(o.String())
	if after.LastHour != h+1000 {
		t.Fatalf("LastHour = %d, want %d", after.LastHour, h+1000)
	}
	// exactly 24 hours credited: hours 0..23 of the last day
	checkSettled(t, v, before, after, 24)

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// TestSettleAbandonedBaseline is TestSettleAbandoned without the elapsed
// time: the difference of the two GAS lines is the cost of the 24-hour catch-up.
func TestSettleAbandonedBaseline(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour(), 7)
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)

	o := user("abandon-base")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Ghost Inn")
	before := town.GetTavern(o.String())

	town.Settle(cross(cur), o.String())
	after := town.GetTavern(o.String())
	if !sameTavern(before, after) {
		t.Fatalf("same-hour settle changed the tavern")
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestSettleIdempotent(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour(), 17)
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)

	o := user("settle-idem")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Twice Inn")
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+3)+5, 0) // mid-hour
	testing.SetContext(ctx)
	town.Settle(cross(cur), o.String())
	first := town.GetTavern(o.String())
	top1 := town.Top()
	town.Settle(cross(cur), o.String())
	second := town.GetTavern(o.String())
	if !sameTavern(first, second) {
		t.Fatalf("second settle in the same hour changed state: %+v -> %+v", *first, *second)
	}
	top2 := town.Top()
	if len(top1) != len(top2) {
		t.Fatalf("leaderboard changed")
	}
	for i := 0; i < len(top1); i++ {
		if top1[i] != top2[i] {
			t.Fatalf("leaderboard changed at %d", i)
		}
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestSettleAnyoneCanCall(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour(), 18)
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)

	o := user("anyone-owner")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Open Door")
	town.SetPrice(cross(cur), 700)
	before := town.GetTavern(o.String())

	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+2), 0)
	testing.SetContext(ctx)
	stranger := user("anyone-stranger")
	testing.SetRealm(testing.NewUserRealm(stranger))
	v := viewPool()
	town.Settle(cross(cur), o.String())
	after := town.GetTavern(o.String())
	if after.LastHour != h+2 {
		t.Fatalf("third-party settle did not settle the owner: LastHour %d", after.LastHour)
	}
	checkSettled(t, v, before, after, 2) // also: price and inventory unchanged
	if town.GetTavern(stranger.String()) != nil {
		t.Fatalf("stranger got a tavern")
	}
	if s, ok := inTop(o); ok && s != after.SeasonScore {
		t.Fatalf("leaderboard score %d != tavern score %d", s, after.SeasonScore)
	}

	// another realm may settle too
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+3), 0)
	testing.SetContext(ctx)
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/keeper"))
	v = viewPool()
	town.Settle(cross(cur), o.String())
	again := town.GetTavern(o.String())
	if again.LastHour != h+3 {
		t.Fatalf("realm caller settle did not settle: LastHour %d", again.LastHour)
	}
	checkSettled(t, v, after, again, 1)

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestSettleNoTavern(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(user("settle-nobody")))
	count := town.TavernCount()
	abortsContains(t, "no joint", func() { town.Settle(cross(cur), user("settle-ghost").String()) })
	abortsContains(t, "no joint", func() { town.Settle(cross(cur), "") })
	if town.TavernCount() != count || town.GetTavern(user("settle-ghost").String()) != nil {
		t.Fatalf("state changed after no-tavern abort")
	}
}

// LastHour ahead of the current hour (block time behind the tavern) counts as
// zero elapsed hours: nothing is credited and nothing changes.
func TestSettleFutureLastHour(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := town.CurrentGameHour()
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+50), 0)
	testing.SetContext(ctx)

	o := user("settle-future")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Time Inn")
	before := town.GetTavern(o.String())

	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+10), 0) // 40 hours before LastHour
	testing.SetContext(ctx)
	if town.CurrentGameHour() >= before.LastHour {
		t.Fatalf("setup: clock not behind LastHour")
	}
	town.Settle(cross(cur), o.String())
	if !sameTavern(before, town.GetTavern(o.String())) {
		t.Fatalf("settle with LastHour in the future changed state")
	}

	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+50), 0)
	testing.SetContext(ctx)
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestEventSeedStable(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+200000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	day := town.CurrentGameHour()/24 + 1 // a day nobody has touched
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(day*24+1), 0)
	testing.SetContext(ctx)

	if _, ok := town.DaySeed(day); ok {
		t.Fatalf("setup: day %d already seeded", day)
	}
	// a read before any action returns no event and stores nothing
	e0 := town.EventToday()
	if e0.Kind != townmath.EventNone || e0.BoostBps != 10000 || e0.GrainMulBps != 10000 || e0.TaxBps != 0 {
		t.Fatalf("unseeded EventToday = %+v", e0)
	}
	town.EventToday()
	town.GoodPriceCg(town.GoodGrain)
	if _, ok := town.DaySeed(day); ok {
		t.Fatalf("a read stored a seed")
	}

	o := user("seed-owner")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Seed Inn")
	base := town.LastSeed()
	town.Settle(cross(cur), o.String())
	s, ok := town.DaySeed(day)
	if !ok {
		t.Fatalf("settle did not store the day seed")
	}
	if s != townmath.Mix(base^uint64(runtime.ChainHeight())) {
		t.Fatalf("seed %d != Mix(lastSeed ^ height)", s)
	}
	if town.LastSeed() != s {
		t.Fatalf("LastSeed not updated")
	}
	want := townmath.EventForDay(s, day)
	if town.EventToday() != want || town.EventToday() != want || town.EventOnDay(day) != want {
		t.Fatalf("EventToday = %+v, want %+v", town.EventToday(), want)
	}

	// same day, later block: the seed stays
	testing.SetHeight(runtime.ChainHeight() + 77)
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(day*24+5), 0)
	testing.SetContext(ctx)
	town.Settle(cross(cur), o.String())
	if s2, _ := town.DaySeed(day); s2 != s || town.EventToday() != want {
		t.Fatalf("seed changed within the day")
	}

	// next day: a new seed chained from the last one
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix((day+1)*24+2), 0)
	testing.SetContext(ctx)
	town.Settle(cross(cur), o.String())
	s3, ok3 := town.DaySeed(day + 1)
	if !ok3 || s3 != townmath.Mix(s^uint64(runtime.ChainHeight())) {
		t.Fatalf("next-day seed %d (stored %v) not chained", s3, ok3)
	}
	if s4, _ := town.DaySeed(day); s4 != s {
		t.Fatalf("old day seed changed")
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// TestTaxOncePerDay picks a block height that makes an untouched day a tax
// day, then checks the tax is taken once and profit can go negative while the
// season score floors profit at 0.
func TestTaxOncePerDay(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+300000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	day := town.CurrentGameHour()/24 + 1
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(day*24+1), 0)
	testing.SetContext(ctx)

	base := town.LastSeed()
	found := int64(0)
	for hgt := int64(1000); hgt < 3000; hgt++ { // about 7% of heights give a tax day
		if townmath.EventForDay(townmath.Mix(base^uint64(hgt)), day).Kind == townmath.EventTaxDay {
			found = hgt
			break
		}
	}
	if found == 0 {
		t.Fatalf("no tax-day height found")
	}
	testing.SetHeight(found)

	o := user("tax-owner")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Tax Inn")
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(day*24+3), 0) // hours 2 and 3: no customers
	testing.SetContext(ctx)
	town.Settle(cross(cur), o.String())
	if town.EventToday().Kind != townmath.EventTaxDay {
		t.Fatalf("setup: today is not a tax day: %+v", town.EventToday())
	}
	tt := town.GetTavern(o.String())
	tax := townmath.MulBps(24000, 800)
	if tt.GoldCg != 24000-tax || tt.ProfitTodayCg != -tax || tt.SeasonProfitCg != -tax || tt.LastTaxDay != day+1 {
		t.Fatalf("after tax: %+v", *tt)
	}
	// negative profit counts as 0: score is reputation only
	if tt.SeasonScore != tt.Rep*2 {
		t.Fatalf("score %d, want %d", tt.SeasonScore, tt.Rep*2)
	}

	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(day*24+5), 0) // hours 4 and 5: no customers
	testing.SetContext(ctx)
	town.Settle(cross(cur), o.String())
	t2 := town.GetTavern(o.String())
	if t2.GoldCg != tt.GoldCg || t2.ProfitTodayCg != -tax {
		t.Fatalf("taxed twice in one day: %+v", *t2)
	}

	// next day: the daily profit counter restarts
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix((day+1)*24+1), 0)
	testing.SetContext(ctx)
	v := viewPool()
	town.Settle(cross(cur), o.String())
	t3 := town.GetTavern(o.String())
	// hours 6..23 of the tax day (no second tax), then hours 0..1 of the next
	// day, with the pool demand of those 20 hours (carry runs across the days)
	milli := expectMilli(v, t2.Weight, day*24+6, (day+1)*24+1)
	dem := make([]int64, len(milli))
	carry := t2.Carry
	for i := 0; i < len(milli); i++ {
		dem[i], carry = townmath.CarryDemand(milli[i], carry)
	}
	in1 := townmath.SettleIn{PriceCg: t2.PriceCg, Rep: t2.Rep, Stock: t2.Stock, Seats: t2.Seats}
	o1 := townmath.SettleRangeDemand(dem[:18], in1)
	ev2 := town.EventOnDay(day + 1)
	gold := t2.GoldCg + o1.RevenueCg
	score1 := town.NextSeasonScore(t2.SeasonScore, t2.ScoreDayStart, t2.SeasonProfitCg+o1.RevenueCg, o1.RepAfter)
	tax2 := int64(0)
	if ev2.TaxBps > 0 {
		tax2 = townmath.MulBps(gold, ev2.TaxBps)
	}
	in2 := townmath.SettleIn{PriceCg: t2.PriceCg, Rep: o1.RepAfter, Stock: o1.StockLeft, Seats: t2.Seats}
	o2 := townmath.SettleRangeDemand(dem[18:], in2)
	if t3.ProfitTodayCg != o2.RevenueCg-tax2 || t3.GoldCg != gold-tax2+o2.RevenueCg || t3.Carry != carry ||
		t3.SeasonProfitCg != t2.SeasonProfitCg+o1.RevenueCg+o2.RevenueCg-tax2 ||
		t3.ScoreDayStart != score1 || t3.Stock != o2.StockLeft || t3.Rep != o2.RepAfter {
		t.Fatalf("across the day boundary: %+v\nwant today %d gold %d dayStart %d", *t3,
			o2.RevenueCg-tax2, gold-tax2+o2.RevenueCg, score1)
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestSeasonScoreDailyCap(cur realm, t *testing.T) {
	// 1_000_000 gold of profit is 1_000_000 points raw; the day adds at most 5000
	if got := town.NextSeasonScore(0, 0, 100_000_000, 500); got != 5000 {
		t.Fatalf("capped score = %d, want 5000", got)
	}
	if got := town.NextSeasonScore(7000, 6000, 100_000_000, 500); got != 11000 {
		t.Fatalf("capped from day start = %d, want 11000", got)
	}
	// under the cap the raw score is used
	if got := town.NextSeasonScore(0, 0, 250000, 360); got != townmath.SeasonScore(250000, 360) {
		t.Fatalf("uncapped = %d", got)
	}
	// the score never falls
	if got := town.NextSeasonScore(9000, 9000, 0, 50); got != 9000 {
		t.Fatalf("fell to %d", got)
	}
	// a day start above the old score is treated as the old score
	if got := town.NextSeasonScore(100, 999999, 100_000_000, 500); got != 5100 {
		t.Fatalf("bad day start = %d, want 5100", got)
	}
	if town.DailyScoreCap != 5000 {
		t.Fatalf("DailyScoreCap = %d", town.DailyScoreCap)
	}
}

func TestSeasonScoreFloor(cur realm, t *testing.T) {
	cases := [][5]int64{
		// old, dayStart, profit, rep, want
		{0, 0, -500000, 360, 720},
		{0, 0, -500000, -40, 0},
		{-50, -50, -1, -1, 0},
		{0, 0, 0, 9999, 1000}, // rep counts at most 500
		{-10, 0, 10000, 0, 100},
	}
	for i := 0; i < len(cases); i++ {
		c := cases[i]
		if got := town.NextSeasonScore(c[0], c[1], c[2], c[3]); got != c[4] {
			t.Fatalf("case %d: NextSeasonScore(%d,%d,%d,%d) = %d, want %d", i, c[0], c[1], c[2], c[3], got, c[4])
		}
	}
}

// A sold-out tavern loses reputation; its score and leaderboard entry stay.
func TestScoreNeverFalls(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour(), 17)
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)

	o := user("never-falls")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Dry Inn")
	prev := int64(0)
	prevTop := int64(0)
	repFell := false
	lastRep := town.GetTavern(o.String()).Rep
	// hours 18 to the next evening: stock runs out, rep drops (with many pubs
	// the share is small, so the sell-out can come after midnight; stop once
	// reputation fell, after at least the original 8 hours)
	for i := int64(1); i <= 8 || (i <= 30 && !repFell); i++ {
		ctx = testing.GetContext()
		ctx.Time = time.Unix(hourUnix(h+i), 0)
		testing.SetContext(ctx)
		town.Settle(cross(cur), o.String())
		tv := town.GetTavern(o.String())
		if tv.SeasonScore < prev {
			t.Fatalf("score fell %d -> %d at step %d", prev, tv.SeasonScore, i)
		}
		if s, ok := inTop(o); ok {
			if s < prevTop || s != tv.SeasonScore {
				t.Fatalf("leaderboard entry %d (prev %d, tavern %d)", s, prevTop, tv.SeasonScore)
			}
			prevTop = s
		}
		if tv.Rep < lastRep {
			repFell = true
		}
		lastRep = tv.Rep
		prev = tv.SeasonScore
	}
	if !repFell {
		t.Fatalf("setup: reputation never fell, test proves nothing")
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// A third party settling one tavern only changes that tavern's leaderboard
// entry; every other entry keeps its score.
func TestLeaderboardOnlyOwnerEntry(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour(), 18)
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)

	a := user("lb-a")
	testing.SetRealm(testing.NewUserRealm(a))
	town.CreateTavern(cross(cur), "Lb A")
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+2), 0)
	testing.SetContext(ctx)
	old := town.Top()

	testing.SetRealm(testing.NewUserRealm(user("lb-stranger")))
	town.Settle(cross(cur), a.String())
	top := town.Top()
	if len(top) > 10 || len(top) < len(old) {
		t.Fatalf("leaderboard length %d (was %d)", len(top), len(old))
	}
	for i := 0; i < len(top); i++ {
		if i > 0 && top[i].Score > top[i-1].Score {
			t.Fatalf("leaderboard not sorted at %d", i)
		}
		if top[i].Owner == a.String() {
			continue
		}
		found := false
		for j := 0; j < len(old); j++ {
			if old[j].Owner == top[i].Owner {
				found = old[j].Score == top[i].Score
			}
		}
		if !found {
			t.Fatalf("entry %s changed or appeared from nowhere", top[i].Owner)
		}
	}
	tv := town.GetTavern(a.String())
	if s, ok := inTop(a); ok {
		if s != tv.SeasonScore {
			t.Fatalf("entry %d != score %d", s, tv.SeasonScore)
		}
	} else if len(top) < 10 || top[len(top)-1].Score < tv.SeasonScore {
		t.Fatalf("tavern with score %d missing from a leaderboard it qualifies for", tv.SeasonScore)
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// The day seed store is a ring of the last 4 game days: older days drop out.
func TestSeedRingBounded(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+400000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	first := town.CurrentGameHour()/24 + 1

	o := user("ring-owner")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Ring Inn")
	for d := first; d < first+10; d++ {
		ctx = testing.GetContext()
		ctx.Time = time.Unix(hourUnix(d*24+3), 0)
		testing.SetContext(ctx)
		town.Settle(cross(cur), o.String())
	}
	last := first + 9
	for d := last - 3; d <= last; d++ {
		if _, ok := town.DaySeed(d); !ok {
			t.Fatalf("day %d (within the window) has no seed", d)
		}
	}
	stored := 0
	for d := first; d <= last; d++ {
		if _, ok := town.DaySeed(d); ok {
			stored++
		}
	}
	if stored != 4 {
		t.Fatalf("%d of the last 10 days hold a seed, want 4", stored)
	}
	if _, ok := town.DaySeed(last - 4); ok {
		t.Fatalf("day %d outside the window still has a seed", last-4)
	}
	// outside the window: the no-event value, no panic
	for _, d := range []int64{last - 4, last - 100, 0, -1, -1 << 62} {
		e := town.EventOnDay(d)
		if e.Kind != townmath.EventNone || e.BoostBps != 10000 || e.GrainMulBps != 10000 || e.TaxBps != 0 {
			t.Fatalf("EventOnDay(%d) = %+v, want no event", d, e)
		}
	}
	// day 0 is a real day number, not an empty slot: it is not stored here
	if _, ok := town.DaySeed(0); ok {
		t.Fatalf("day 0 reported a seed it never had")
	}
	if s, _ := town.DaySeed(last); town.LastSeed() != s {
		t.Fatalf("LastSeed is not the newest day seed")
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// Top returns a copy: changing it does not change the stored leaderboard.
func TestTopReturnsCopy(cur realm, t *testing.T) {
	// own setup: a pub that earns through the busy evening hours, so the
	// board holds an entry whatever ran before (alone it would be empty)
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+500000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour(), 16)
	o := user("top-copy-pub")
	testing.SetRealm(testing.NewUserRealm(o))
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)
	town.CreateTavern(cross(cur), "Copy Inn")
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+6), 0)
	testing.SetContext(ctx)
	town.Settle(cross(cur), o.String())
	if town.GetTavern(o.String()).SeasonScore <= 0 {
		t.Fatalf("setup: the pub scored nothing")
	}
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)

	a := town.Top()
	if len(a) == 0 {
		t.Fatalf("setup: empty leaderboard")
	}
	if len(a) > town.TopN {
		t.Fatalf("leaderboard longer than TopN: %d", len(a))
	}
	keep := a[0]
	a[0] = townmath.Entry{Owner: "mallory", Score: 1 << 40}
	if b := town.Top(); b[0] != keep {
		t.Fatalf("stored entry changed through the copy: %v", b[0])
	}
}

// A farm's season score grows by at most DailyFarmScoreCap per day, never
// falls, and treats bad inputs (negative or a day start above the old score)
// safely. Pure function: independent of suite order.
func TestFarmScoreDailyCap(cur realm, t *testing.T) {
	dcap := town.DailyFarmScoreCap
	if dcap != 200 {
		t.Fatalf("DailyFarmScoreCap = %d", dcap)
	}
	cases := [][4]int64{
		// old, dayStart, seasonProd, want
		{0, 0, 150, 150},             // under the cap: production counts in full
		{0, 0, 5000, dcap},           // over the cap in one day: capped
		{300, 300, 5000, 300 + dcap}, // capped from the day start
		{900, 900, 100, 900},         // never falls
		{100, 999, 5000, 100 + dcap}, // day start above the old score is the old score
		{-5, -5, -5, 0},              // negatives clamp to zero
	}
	for i := 0; i < len(cases); i++ {
		c := cases[i]
		if got := town.NextFarmScore(c[0], c[1], c[2]); got != c[3] {
			t.Fatalf("case %d: NextFarmScore(%d,%d,%d) = %d, want %d", i, c[0], c[1], c[2], got, c[3])
		}
	}
}
