package town_test

import (
	"chain"
	"testing"
	"time"

	"gno.land/p/tavern/townmath"
	town "gno.land/r/tavern/town"
)

// Action tests run inside one game hour unless they say otherwise, so the
// settle each action runs first credits nothing and balances are exact.

func TestSetPriceBounds(cur realm, t *testing.T) {
	o := user("price-owner")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Price Inn")
	before := town.GetTavern(o.String())
	bad := []int64{199, 1201, 0, -1, -600, 1 << 62}
	for _, p := range bad {
		abortsContains(t, "price must be", func() { town.SetPrice(cross(cur), p) })
	}
	if !sameTavern(before, town.GetTavern(o.String())) {
		t.Fatalf("state changed after bad prices")
	}
	town.SetPrice(cross(cur), 200)
	if town.GetTavern(o.String()).PriceCg != 200 {
		t.Fatalf("price 200 not set")
	}
	town.SetPrice(cross(cur), 1200)
	if town.GetTavern(o.String()).PriceCg != 1200 {
		t.Fatalf("price 1200 not set")
	}
}

func TestHire(cur realm, t *testing.T) {
	o := user("hire-owner")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Staff Inn")
	town.Hire(cross(cur))
	tv := town.GetTavern(o.String())
	if !tv.HasBarmaid || tv.GoldCg != 24000-12000 || tv.ProfitTodayCg != -12000 || tv.SeasonProfitCg != -12000 {
		t.Fatalf("after hire: %+v", *tv)
	}
	abortsContains(t, "already has a barmaid", func() { town.Hire(cross(cur)) })
	if !sameTavern(tv, town.GetTavern(o.String())) {
		t.Fatalf("second hire changed state")
	}
}

// A barmaid raises demand: the pub's weight uses StaffBps 12500, so its
// share of the pool grows.
func TestHireBoostsSettle(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	// hour 10 is quiet: neither seats nor stock cap the extra customers
	h := nextHourOfDay(town.CurrentGameHour(), 9)

	// step to a day that is not a rival day (x0.7 on the pool), so the hour's
	// share stays large enough to show the barmaid (each settle seeds the
	// day; a helper tavern does the stepping, so the tested one starts fresh)
	w := user("hire-boost-warm")
	testing.SetRealm(testing.NewUserRealm(w))
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)
	town.CreateTavern(cross(cur), "Warm Inn")
	for d := 0; d < 15; d++ {
		ctx = testing.GetContext()
		ctx.Time = time.Unix(hourUnix(h), 0)
		testing.SetContext(ctx)
		town.Settle(cross(cur), w.String())
		if town.EventToday().Kind != townmath.EventRival {
			break
		}
		h += 24
	}
	if town.EventToday().Kind == townmath.EventRival {
		t.Fatalf("setup: 15 rival days in a row")
	}
	o := user("hire-boost")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Busy Inn")
	town.Hire(cross(cur))
	before := town.GetTavern(o.String())
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+1), 0)
	testing.SetContext(ctx)
	v := viewPool()
	town.Settle(cross(cur), o.String())
	after := town.GetTavern(o.String())
	milli := checkSettled(t, v, before, after, 1)
	// the same hour without the barmaid: a smaller weight, in a smaller total
	plain := expectWeight(before.PriceCg, before.Rep, before.Seats, false)
	if plain >= before.Weight {
		t.Fatalf("setup: barmaid weight %d not above plain %d", before.Weight, plain)
	}
	vp := v
	vp.w -= before.Weight - plain
	noBarmaid := expectMilli(vp, plain, h+1, h+1)
	if milli[0] <= noBarmaid[0] {
		t.Fatalf("barmaid demand %d milli not above %d without", milli[0], noBarmaid[0])
	}
	// neither seats nor stock cap hour 10, so the realm served the whole share
	if (before.Stock-after.Stock)*1000+after.Carry != milli[0] {
		t.Fatalf("served %d carry %d, want %d milli", before.Stock-after.Stock, after.Carry, milli[0])
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestHireNotEnoughGold(cur realm, t *testing.T) {
	o := user("hire-poor")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Poor Inn")
	// spend down below 12000: 40 hops at the Town Farm price (130% of about
	// 350, at least 299 at any supply), then grain; at most 60 units a day
	town.BuyGood(cross(cur), town.GoodHops, 40)
	for town.GetTavern(o.String()).GoldCg >= 12000 {
		town.BuyGood(cross(cur), town.GoodGrain, 10)
	}
	before := town.GetTavern(o.String())
	abortsContains(t, "not enough gold", func() { town.Hire(cross(cur)) })
	if !sameTavern(before, town.GetTavern(o.String())) {
		t.Fatalf("state changed after failed hire")
	}
}

func TestBuyGoodValidation(cur realm, t *testing.T) {
	o := user("buy-validate")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Shop Inn")
	before := town.GetTavern(o.String())
	supply := town.MarketSupply(town.GoodGrain)
	for _, q := range []int64{0, -1, 101, -1 << 62, 1 << 62} {
		abortsContains(t, "quantity must be", func() { town.BuyGood(cross(cur), town.GoodGrain, q) })
	}
	for _, g := range []int{-1, 4, 9, 1 << 30} {
		abortsContains(t, "unknown good", func() { town.BuyGood(cross(cur), g, 1) })
	}
	// 60 mead (the daily Town Farm limit per player) at 130% of at least
	// 723 cg costs far more than 24000 cg
	abortsContains(t, "not enough gold", func() { town.BuyGood(cross(cur), town.GoodMead, 60) })
	if !sameTavern(before, town.GetTavern(o.String())) || town.MarketSupply(town.GoodGrain) != supply {
		t.Fatalf("state changed after bad buys")
	}
	abortsContains(t, "unknown good", func() { town.GoodPriceCg(7) })
	abortsContains(t, "unknown good", func() { town.MarketSupply(-2) })
}

// Town grain is at most 230 cg (supply >= 1000 of 3000), 299 at the Town
// Farm's opening 130%, so 60 grain fits the 24000 cg start gold on a day
// the town has not bought much yet. The calm-market loops also skip
// shortage days (the Town Farm's price ramps twice as fast on them).
const calmGrainSupply int64 = 1000

func TestBuyGoodCharges(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour(), 3) // night: no sales

	o := user("buy-charges")
	testing.SetRealm(testing.NewUserRealm(o))
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)
	town.CreateTavern(cross(cur), "Grain Inn")
	// step one game day at a time (each settle stores the day's seed and the
	// supply drift) until the market is calm
	calm := false
	for d := int64(0); d <= 15; d++ {
		ctx = testing.GetContext()
		ctx.Time = time.Unix(hourUnix(h+d*24), 0)
		testing.SetContext(ctx)
		town.Settle(cross(cur), o.String())
		if town.EventToday().Kind != townmath.EventShortage && town.MarketSupply(town.GoodGrain) >= calmGrainSupply {
			calm = true
			break
		}
	}
	if !calm {
		t.Fatalf("setup: no calm grain market within 15 game days (event %+v, supply %d)",
			town.EventToday(), town.MarketSupply(town.GoodGrain))
	}
	for _, q := range []int64{59, 1} {
		before := town.GetTavern(o.String())
		// the Town Farm price at today's ramp (what the town bought today)
		price := townmath.TownFarmSellCg(town.GoodPriceCg(town.GoodGrain), town.TownFarmSellBpsToday())
		supply := town.MarketSupply(town.GoodGrain)
		if q*price > before.GoldCg {
			t.Fatalf("setup: %d grain at %d cg exceeds gold %d", q, price, before.GoldCg)
		}
		town.BuyGood(cross(cur), town.GoodGrain, q)
		after := town.GetTavern(o.String())
		if after.GoldCg != before.GoldCg-q*price || after.Inv[town.GoodGrain] != before.Inv[town.GoodGrain]+q ||
			after.ProfitTodayCg != before.ProfitTodayCg-q*price {
			t.Fatalf("buy %d at %d: %+v -> %+v", q, price, *before, *after)
		}
		if town.MarketSupply(town.GoodGrain) != supply-q {
			t.Fatalf("supply %d, want %d", town.MarketSupply(town.GoodGrain), supply-q)
		}
		if townmath.TownFarmSellCg(town.GoodPriceCg(town.GoodGrain), town.TownFarmSellBpsToday()) < price {
			t.Fatalf("buying made grain cheaper")
		}
		if after.Stock != before.Stock || after.PriceCg != before.PriceCg {
			t.Fatalf("buy changed stock or price")
		}
	}
	// 60 bought today: the daily limit per player (120) refuses 61 more
	before := town.GetTavern(o.String())
	abortsContains(t, "town farm limit reached", func() { town.BuyGood(cross(cur), town.GoodGrain, 61) })
	if !sameTavern(before, town.GetTavern(o.String())) {
		t.Fatalf("refused buy changed state")
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// Mead costs at least 723 cg at any supply, 939 at the Town Farm's 130%, so
// 60 (the daily limit per player) never fits 24000 cg.
func TestBuyGoodNotEnoughGold(cur realm, t *testing.T) {
	o := user("buy-poor")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Thin Inn")
	before := town.GetTavern(o.String())
	supply := town.MarketSupply(town.GoodMead)
	abortsContains(t, "not enough gold", func() { town.BuyGood(cross(cur), town.GoodMead, 60) })
	if !sameTavern(before, town.GetTavern(o.String())) || town.MarketSupply(town.GoodMead) != supply {
		t.Fatalf("state changed after unaffordable buy")
	}
}

func TestGoodPrices(cur realm, t *testing.T) {
	// a neutral supply (half the target) gives the base price
	bases := [4]int64{600, 200, 350, 1100}
	targets := [4]int64{2000, 3000, 1500, 800}
	for g := 0; g < 4; g++ {
		s := town.MarketSupply(g)
		// the supply alone sets the price (no shortage multiplier on grain)
		want := townmath.PriceFromSupply(bases[g], townmath.SupplyBps(s, targets[g]))
		if got := town.GoodPriceCg(g); got != want {
			t.Fatalf("good %d price %d, want %d (supply %d)", g, got, want, s)
		}
		if s < 0 || s > targets[g] {
			t.Fatalf("good %d supply %d out of bounds", g, s)
		}
	}
}

// Town supply drifts back toward half the target as game hours pass.
func TestSupplyDrifts(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := town.CurrentGameHour()
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)

	o := user("drift-owner")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Drift Inn")
	town.BuyGood(cross(cur), town.GoodHops, 50)
	low := town.MarketSupply(town.GoodHops)
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+5), 0)
	testing.SetContext(ctx)
	want := townmath.DriftSupply(low, 1500, 5)
	if got := town.MarketSupply(town.GoodHops); got != want {
		t.Fatalf("drifted supply %d, want %d", got, want)
	}
	town.Settle(cross(cur), o.String()) // a touch stores the drift
	if got := town.MarketSupply(town.GoodHops); got != want {
		t.Fatalf("stored supply %d, want %d", got, want)
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestBrewNeedsGrain(cur realm, t *testing.T) {
	o := user("brew-grain")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Brew Inn")
	before := town.GetTavern(o.String())
	abortsContains(t, "not enough grain", func() { town.Brew(cross(cur)) })
	if !sameTavern(before, town.GetTavern(o.String())) {
		t.Fatalf("state changed after brew without grain")
	}
	town.BuyGood(cross(cur), town.GoodGrain, 11)
	mid := town.GetTavern(o.String())
	abortsContains(t, "not enough grain", func() { town.Brew(cross(cur)) })
	if !sameTavern(mid, town.GetTavern(o.String())) {
		t.Fatalf("state changed after brew with 11 grain")
	}
	town.BuyGood(cross(cur), town.GoodGrain, 1)
	town.Brew(cross(cur))
	after := town.GetTavern(o.String())
	if after.Inv[town.GoodGrain] != 0 || after.Stock != mid.Stock+12 {
		t.Fatalf("brew: %+v", *after)
	}
}

func TestBrewStockCap(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour(), 17)

	// warm up the market on a helper tavern until grain is calm (see
	// TestBuyGoodCharges), one game day per step
	w := user("brew-cap-warm")
	testing.SetRealm(testing.NewUserRealm(w))
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)
	town.CreateTavern(cross(cur), "Warm Inn")
	calm := false
	for d := int64(0); d <= 15; d++ {
		ctx = testing.GetContext()
		ctx.Time = time.Unix(hourUnix(h), 0)
		testing.SetContext(ctx)
		town.Settle(cross(cur), w.String())
		if town.EventToday().Kind != townmath.EventShortage && town.MarketSupply(town.GoodGrain) >= calmGrainSupply {
			calm = true
			break
		}
		h += 24
	}
	if !calm {
		t.Fatalf("setup: no calm grain market within 15 game days")
	}

	o := user("brew-cap")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Full Inn")
	// buy now, while the price is known to be low (60 x <= 299 cg; 60 is the
	// daily Town Farm limit per player and all a brew to the cap can need)
	town.BuyGood(cross(cur), town.GoodGrain, 60)
	// sell until stock is a multiple of 12 (0 at the latest), so brewing can
	// land exactly on the cap of 60
	end := h
	for i := int64(1); i <= 48 && town.GetTavern(o.String()).Stock%12 != 0; i++ {
		end = h + i
		ctx = testing.GetContext()
		ctx.Time = time.Unix(hourUnix(end), 0)
		testing.SetContext(ctx)
		town.Settle(cross(cur), o.String())
	}
	s := town.GetTavern(o.String()).Stock
	if s%12 != 0 {
		t.Fatalf("setup: stock %d never reached a multiple of 12", s)
	}
	// the brew past the cap must find 12 grain left, so it fails on the cap:
	// at stock 0 the 60 grain all go into brews, so buy 12 more the next
	// game day (a new daily limit; with no stock nothing sells meanwhile)
	grain := int64(60)
	if s == 0 {
		ctx = testing.GetContext()
		ctx.Time = time.Unix(hourUnix(end+24), 0)
		testing.SetContext(ctx)
		town.BuyGood(cross(cur), town.GoodGrain, 12)
		grain += 12
		if town.GetTavern(o.String()).Stock != 0 {
			t.Fatalf("setup: stock changed while empty")
		}
	}
	for town.GetTavern(o.String()).Stock < 60 { // at most 5 brews
		town.Brew(cross(cur))
	}
	full := town.GetTavern(o.String())
	if full.Stock != 60 || full.Inv[town.GoodGrain] != grain-(60-s) {
		t.Fatalf("at cap: stock %d grain %d (from stock %d)", full.Stock, full.Inv[town.GoodGrain], s)
	}
	abortsContains(t, "stock full", func() { town.Brew(cross(cur)) })
	if !sameTavern(full, town.GetTavern(o.String())) {
		t.Fatalf("state changed after brew at cap")
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// A brew that would pass 60 is refused (54 + 12 > 60).
func TestBrewWouldOverflow(cur realm, t *testing.T) {
	o := user("brew-overflow")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Over Inn")
	town.BuyGood(cross(cur), town.GoodGrain, 48)
	town.Brew(cross(cur))
	town.Brew(cross(cur))
	town.Brew(cross(cur))
	tv := town.GetTavern(o.String())
	if tv.Stock != 54 || tv.Inv[town.GoodGrain] != 12 {
		t.Fatalf("setup: %+v", *tv)
	}
	abortsContains(t, "stock full", func() { town.Brew(cross(cur)) })
	if !sameTavern(tv, town.GetTavern(o.String())) {
		t.Fatalf("state changed after overflowing brew")
	}
}

func TestActionsNoTavern(cur realm, t *testing.T) {
	n := user("actions-nobody")
	testing.SetRealm(testing.NewUserRealm(n))
	count := town.TavernCount()
	abortsContains(t, "no tavern", func() { town.SetPrice(cross(cur), 600) })
	abortsContains(t, "no tavern", func() { town.Hire(cross(cur)) })
	abortsContains(t, "no tavern", func() { town.BuyGood(cross(cur), town.GoodGrain, 1) })
	abortsContains(t, "no tavern", func() { town.Brew(cross(cur)) })
	if town.GetTavern(n.String()) != nil || town.TavernCount() != count {
		t.Fatalf("state changed after no-tavern aborts")
	}
}

// Actions on a tavern only ever touch the caller's own tavern.
func TestActionsOnlyOwnTavern(cur realm, t *testing.T) {
	o := user("own-owner")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Mine Inn")
	before := town.GetTavern(o.String())
	m := user("own-mallory")
	testing.SetRealm(testing.NewUserRealm(m))
	abortsContains(t, "no tavern", func() { town.SetPrice(cross(cur), 1200) })
	abortsContains(t, "no tavern", func() { town.Hire(cross(cur)) })
	if !sameTavern(before, town.GetTavern(o.String())) {
		t.Fatalf("another address changed the tavern")
	}
}

func TestActionsFromRealmAbort(cur realm, t *testing.T) {
	o := user("realm-owner")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Proxy Target")
	before := town.GetTavern(o.String())
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/other"))
	abortsContains(t, "user call", func() { town.SetPrice(cross(cur), 600) })
	abortsContains(t, "user call", func() { town.Hire(cross(cur)) })
	abortsContains(t, "user call", func() { town.BuyGood(cross(cur), town.GoodGrain, 1) })
	abortsContains(t, "user call", func() { town.Brew(cross(cur)) })
	if !sameTavern(before, town.GetTavern(o.String())) {
		t.Fatalf("state changed after realm-caller aborts")
	}
}

func TestActionsRejectCoins(cur realm, t *testing.T) {
	o := user("coins-actions")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Coin Inn")
	town.BuyGood(cross(cur), town.GoodGrain, 12)
	before := town.GetTavern(o.String())
	testing.SetOriginSend(chain.NewCoins(chain.NewCoin("ugnot", 1000000)))
	abortsContains(t, "no coins", func() { town.Settle(cross(cur), o.String()) })
	abortsContains(t, "no coins", func() { town.SetPrice(cross(cur), 700) })
	abortsContains(t, "no coins", func() { town.Hire(cross(cur)) })
	abortsContains(t, "no coins", func() { town.BuyGood(cross(cur), town.GoodGrain, 1) })
	abortsContains(t, "no coins", func() { town.Brew(cross(cur)) })
	testing.SetOriginSend(chain.NewCoins())
	if !sameTavern(before, town.GetTavern(o.String())) {
		t.Fatalf("state changed after coin aborts")
	}
}

func TestPausedRejectsActions(cur realm, t *testing.T) {
	o := user("paused-actions")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Sleepy Inn")
	town.BuyGood(cross(cur), town.GoodGrain, 12)
	before := town.GetTavern(o.String())
	supply := town.MarketSupply(town.GoodGrain)

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), true)

	testing.SetRealm(testing.NewUserRealm(o))
	abortsContains(t, "paused", func() { town.Settle(cross(cur), o.String()) })
	abortsContains(t, "paused", func() { town.SetPrice(cross(cur), 700) })
	abortsContains(t, "paused", func() { town.Hire(cross(cur)) })
	abortsContains(t, "paused", func() { town.BuyGood(cross(cur), town.GoodGrain, 1) })
	abortsContains(t, "paused", func() { town.Brew(cross(cur)) })
	// reads still work
	if !sameTavern(before, town.GetTavern(o.String())) || town.MarketSupply(town.GoodGrain) != supply ||
		town.GoodPriceCg(town.GoodAle) <= 0 || town.EventToday().BoostBps <= 0 || len(town.Top()) > 10 {
		t.Fatalf("state changed or reads failed while paused")
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), false)
	testing.SetRealm(testing.NewUserRealm(o))
	town.Brew(cross(cur))
	if town.GetTavern(o.String()).Stock != before.Stock+12 {
		t.Fatalf("brew failed after unpause")
	}
}
