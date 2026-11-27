package town_test

import (
	"chain"
	"testing"
	"time"

	"gno.land/p/nt/ufmt/v0"
	"gno.land/p/joint/townmath"
	town "gno.land/r/joint/town"
)

// The idle pass: a pub whose owner has not acted for 48 game hours can be
// pruned by anyone. It is settled first, then leaves the town totals and
// earns nothing until its owner's next own action rejoins it.


// sameFull is sameAll plus the idle and listing fields.
func sameFull(a, b *town.Tavern) bool {
	return sameAll(a, b) && a.Dormant == b.Dormant && a.LastActionHour == b.LastActionHour &&
		a.OpenListings == b.OpenListings
}

// totals is the town totals as one comparable value.
type totals struct{ pubs, farms, w, price, pw int64 }

func townTotals() totals {
	p, f, w, pr := town.TownStats()
	return totals{p, f, w, pr, town.TownPriceWeight()}
}

// setHour moves block time to the start of game hour h.
func setHour(h int64) {
	ctx := testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)
}

// fastClock moves block time well past the clock anchor; the test body then
// calls SetSecondsPerGameHour(10), which re-anchors there.
func fastClock() {
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
}

func TestPruneNeedsIdle48(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := town.CurrentGameHour() + 1
	setHour(h)
	if town.IdleAfterHours != 48 {
		t.Fatalf("IdleAfterHours %d", town.IdleAfterHours)
	}

	o := user("pr-idle48")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Idle Inn")
	if g := town.GetTavern(o.String()); g.LastActionHour != h || g.Dormant != 0 {
		t.Fatalf("new pub: last action %d (want %d), dormant %d", g.LastActionHour, h, g.Dormant)
	}
	k := user("pr-idle48-keeper")
	testing.SetRealm(testing.NewUserRealm(k))
	setHour(h + 47)
	before := town.GetTavern(o.String())
	t0 := townTotals()
	abortsContains(t, "town: not idle", func() { town.Prune(cross(cur), o.String()) })
	if !sameFull(before, town.GetTavern(o.String())) || townTotals() != t0 {
		t.Fatalf("refused prune changed state")
	}
	setHour(h + 48)
	town.Prune(cross(cur), o.String())
	if g := town.GetTavern(o.String()); g.Dormant != 1 || g.LastHour != h+48 {
		t.Fatalf("pruned pub: dormant %d last hour %d", g.Dormant, g.LastHour)
	}
	checkRecount(t)

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestPruneRemovesFromTotals(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := town.CurrentGameHour() + 1
	setHour(h)

	o := user("pr-totals")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Totals Idle")
	town.SetPrice(cross(cur), 750) // a price other than the start price
	k := user("pr-totals-keeper")
	testing.SetRealm(testing.NewUserRealm(k))
	now := h + 48
	setHour(now)
	town.Settle(cross(cur), o.String()) // the prune's own settle then credits nothing
	g := town.GetTavern(o.String())
	t0 := townTotals()
	if g.Weight <= 0 || g.PriceCg != 750 || t0.pubs < 1 {
		t.Fatalf("setup: pub %+v, totals %+v", *g, t0)
	}
	town.Prune(cross(cur), o.String())
	want := totals{t0.pubs - 1, t0.farms, t0.w - g.Weight, t0.price - 750, t0.pw - 750*g.Weight}
	if got := townTotals(); got != want {
		t.Fatalf("totals after prune %+v, want %+v", got, want)
	}
	slot, p, w, pw, set := town.PoolSnapshot(now)
	if !set || slot != now || p != want.pubs || w != want.w || pw != want.pw {
		t.Fatalf("snapshot of hour %d: (%d %d %d %d %v), want the new totals %+v", now, slot, p, w, pw, set, want)
	}
	// the stored weight is kept; nothing else of the pub changes
	a := town.GetTavern(o.String())
	if a.Weight != g.Weight || a.Dormant != 1 {
		t.Fatalf("pruned pub weight %d (want %d) dormant %d", a.Weight, g.Weight, a.Dormant)
	}
	a.Dormant = 0
	if !sameFull(g, a) {
		t.Fatalf("prune changed the pub: %+v -> %+v", *g, *a)
	}
	checkRecount(t)

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// The prune settles first: the hours up to the prune hour are credited at
// the shares of the town the pub was still part of.
func TestPruneCreditsHoursFirst(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour()+1, 20)
	setHour(h)

	o := user("pr-credit")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Credit Idle")
	k := user("pr-credit-keeper")
	testing.SetRealm(testing.NewUserRealm(k))
	setHour(h + 48)
	before := town.GetTavern(o.String())
	c0, d0 := town.GoldFlow()
	v := viewPool()
	town.Prune(cross(cur), o.String())
	after := town.GetTavern(o.String())
	milli := checkSettled(t, v, before, after, 24)
	if sumOf(milli) <= 0 || after.Stock >= before.Stock {
		t.Fatalf("setup: the prune credited no sales (milli %v, stock %d -> %d)", milli, before.Stock, after.Stock)
	}
	if after.LastHour != h+48 || after.Dormant != 1 || after.LastActionHour != h {
		t.Fatalf("pruned pub: last hour %d dormant %d last action %d", after.LastHour, after.Dormant, after.LastActionHour)
	}
	// the credited revenue is created gold, as in any settle
	c1, d1 := town.GoldFlow()
	if (c1-c0)-(d1-d0) != after.GoldCg-before.GoldCg {
		t.Fatalf("gold flow %d - %d does not match the gold change %d", c1-c0, d1-d0, after.GoldCg-before.GoldCg)
	}
	checkRecount(t)

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// A dormant pub earns nothing: a third party's settle moves only LastHour
// (and starts the day's books on a new day), never gold, stock, reputation,
// score, the totals or the leaderboard.
func TestDormantEarnsNothing(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour()+1, 18)
	setHour(h)

	o := user("pr-dormant")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Sleeping Idle")
	town.SetPrice(cross(cur), 1200) // sells slowly: stock is left when it sleeps
	k := user("pr-dormant-keeper")
	testing.SetRealm(testing.NewUserRealm(k))
	setHour(h + 48)
	town.Prune(cross(cur), o.String())
	d := town.GetTavern(o.String())
	if d.Stock <= 0 || d.Dormant != 1 {
		t.Fatalf("setup: dormant pub %+v has no stock to sell", *d)
	}
	t0 := townTotals()
	c0, dd0 := town.GoldFlow()
	s0, listed0 := inTop(o)
	for _, step := range []int64{2, 3, 26} { // evening hours, then the next day
		now := h + 48 + step
		setHour(now)
		town.Settle(cross(cur), o.String())
		a := town.GetTavern(o.String())
		if now/24 != d.LastHour/24 {
			d.ProfitTodayCg = 0
			d.ScoreDayStart = d.SeasonScore
		}
		d.LastHour = now
		if !sameFull(d, a) {
			t.Fatalf("settle at +%d changed a dormant pub: want %+v, got %+v", step, *d, *a)
		}
		if townTotals() != t0 {
			t.Fatalf("dormant settle moved the totals")
		}
		if c, dd := town.GoldFlow(); c != c0 || dd != dd0 {
			t.Fatalf("dormant settle moved the gold flow")
		}
		if s, listed := inTop(o); s != s0 || listed != listed0 {
			t.Fatalf("dormant settle moved the leaderboard entry")
		}
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// Each own action (SetPrice, Hire, Brew, BuyGood) rejoins a dormant pub
// once, with no credit for the dormant hours; a refused action leaves it
// dormant with the totals unchanged.
func TestOwnerActionRejoins(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour()+1, 3)
	setHour(h)

	names := []string{"pr-rejoin-price", "pr-rejoin-hire", "pr-rejoin-brew", "pr-rejoin-buy"}
	pubs := make([]address, len(names))
	for i, n := range names {
		pubs[i] = user(n)
	}
	testing.SetRealm(testing.NewUserRealm(pubs[0]))
	town.CreateTavern(cross(cur), "Rejoin Price")
	testing.SetRealm(testing.NewUserRealm(pubs[1]))
	town.CreateTavern(cross(cur), "Rejoin Hire")
	testing.SetRealm(testing.NewUserRealm(pubs[2]))
	town.CreateTavern(cross(cur), "Rejoin Brew")
	town.BuyGood(cross(cur), town.GoodGrain, town.BrewGrain)
	town.BuyGood(cross(cur), town.GoodHops, town.BrewHops)
	testing.SetRealm(testing.NewUserRealm(pubs[3]))
	town.CreateTavern(cross(cur), "Rejoin Buy")

	// settle all at the prune hour first, so the totals before the prunes
	// already hold the settled weights
	k := user("pr-rejoin-keeper")
	testing.SetRealm(testing.NewUserRealm(k))
	setHour(h + 48)
	for _, p := range pubs {
		town.Settle(cross(cur), p.String())
	}
	t0 := townTotals()
	g0 := make([]*town.Tavern, len(pubs))
	sumW, sumP, sumPW := int64(0), int64(0), int64(0)
	for i, p := range pubs {
		g0[i] = town.GetTavern(p.String())
		sumW += g0[i].Weight
		sumP += g0[i].PriceCg
		sumPW += g0[i].PriceCg * g0[i].Weight
		town.Prune(cross(cur), p.String())
	}
	t1 := townTotals()
	if t1 != (totals{t0.pubs - 4, t0.farms, t0.w - sumW, t0.price - sumP, t0.pw - sumPW}) {
		t.Fatalf("totals after 4 prunes %+v from %+v", t1, t0)
	}

	// 30 dormant hours, evenings included; refused actions first
	now := h + 48 + 30
	setHour(now)
	testing.SetRealm(testing.NewUserRealm(pubs[0]))
	abortsContains(t, "price must be", func() { town.SetPrice(cross(cur), 100) })
	abortsContains(t, "not enough grain", func() { town.Brew(cross(cur)) })
	testing.SetRealm(testing.NewUserRealm(pubs[3]))
	abortsContains(t, "not enough grain", func() { town.Brew(cross(cur)) })
	for i, p := range pubs {
		g := town.GetTavern(p.String())
		if g.Dormant != 1 || g.LastHour != h+48 || g.GoldCg != g0[i].GoldCg {
			t.Fatalf("a refused action rejoined %s: %+v", names[i], *g)
		}
	}
	if townTotals() != t1 {
		t.Fatalf("refused actions moved the totals")
	}

	// the actions
	type step struct {
		dw, dp, dpw, dGold, dStock int64
	}
	steps := make([]step, len(pubs))
	for i, p := range pubs {
		tb := townTotals()
		testing.SetRealm(testing.NewUserRealm(p))
		r, s := g0[i].Rep, g0[i].Seats
		var st step
		switch i {
		case 0:
			town.SetPrice(cross(cur), 800)
			w := expectWeight(800, r, s, false)
			st = step{dw: w - g0[i].Weight, dp: 200, dpw: 800*w - 600*g0[i].Weight}
		case 1:
			town.Hire(cross(cur))
			w := expectWeight(600, r, s, true)
			st = step{dw: w - g0[i].Weight, dpw: 600 * (w - g0[i].Weight), dGold: -town.HireCostCg}
		case 2:
			town.Brew(cross(cur))
			st = step{dStock: town.BrewAle}
		case 3:
			unit := townmath.TownFarmSellCg(town.GoodPriceCg(town.GoodGrain), town.TownFarmSellBpsFor(p.String()))
			town.BuyGood(cross(cur), town.GoodGrain, 5)
			st = step{dGold: -5 * unit}
		}
		steps[i] = st
		ta := townTotals()
		want := totals{tb.pubs + 1, tb.farms, tb.w + g0[i].Weight + st.dw, tb.price + g0[i].PriceCg + st.dp,
			tb.pw + g0[i].PriceCg*g0[i].Weight + st.dpw}
		if ta != want {
			t.Fatalf("%s: totals %+v, want %+v", names[i], ta, want)
		}
		a := town.GetTavern(p.String())
		if a.Dormant != 0 || a.LastHour != now || a.LastActionHour != now || a.Rep != g0[i].Rep ||
			a.GoldCg != g0[i].GoldCg+st.dGold || a.Stock != g0[i].Stock+st.dStock ||
			a.SeasonScore != g0[i].SeasonScore || a.Carry != g0[i].Carry {
			t.Fatalf("%s after rejoin: %+v (before the prune %+v)", names[i], *a, *g0[i])
		}
		// a second action does not rejoin again
		tb = townTotals()
		town.SetPrice(cross(cur), a.PriceCg)
		if townTotals() != tb {
			t.Fatalf("%s: a second action moved the totals", names[i])
		}
	}
	sumDW, sumDP, sumDPW := int64(0), int64(0), int64(0)
	for _, st := range steps {
		sumDW += st.dw
		sumDP += st.dp
		sumDPW += st.dpw
	}
	if got := townTotals(); got != (totals{t0.pubs, t0.farms, t0.w + sumDW, t0.price + sumDP, t0.pw + sumDPW}) {
		t.Fatalf("totals %+v, want those before the prunes %+v plus the actions' deltas", got, t0)
	}
	checkRecount(t)

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// Settle by another address never moves LastActionHour: the pub stays
// prunable.
func TestThirdPartySettleDoesNotResetIdle(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := town.CurrentGameHour() + 1
	setHour(h)

	o := user("pr-third")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Third Idle")
	k := user("pr-third-keeper")
	testing.SetRealm(testing.NewUserRealm(k))
	for _, step := range []int64{10, 30, 47} {
		setHour(h + step)
		town.Settle(cross(cur), o.String())
		if g := town.GetTavern(o.String()); g.LastActionHour != h || g.LastHour != h+step {
			t.Fatalf("settle at +%d: last action %d (want %d), last hour %d", step, g.LastActionHour, h, g.LastHour)
		}
	}
	abortsContains(t, "town: not idle", func() { town.Prune(cross(cur), o.String()) })
	setHour(h + 48)
	town.Prune(cross(cur), o.String())
	if town.GetTavern(o.String()).Dormant != 1 {
		t.Fatalf("pub not pruned")
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestPruneGuards(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := town.CurrentGameHour() + 1
	setHour(h)

	o := user("pr-guard-pub")
	f := user("pr-guard-farm")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Guard Idle")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Guard Farm")
	k := user("pr-guard-keeper")
	testing.SetRealm(testing.NewUserRealm(k))
	setHour(h + 60)
	town.Settle(cross(cur), o.String())
	town.Settle(cross(cur), f.String())
	po, pf, t0 := town.GetTavern(o.String()), town.GetTavern(f.String()), townTotals()
	same := func(step string) {
		if !sameFull(po, town.GetTavern(o.String())) || !sameFull(pf, town.GetTavern(f.String())) || townTotals() != t0 {
			t.Fatalf("%s changed state", step)
		}
	}

	abortsContains(t, "town: joints only", func() { town.Prune(cross(cur), f.String()) })
	same("farm prune")
	abortsContains(t, "no tavern", func() { town.Prune(cross(cur), user("pr-guard-nobody").String()) })
	same("unknown owner")
	testing.SetOriginSend(chain.NewCoins(chain.NewCoin("ugnot", 1)))
	abortsContains(t, "no coins", func() { town.Prune(cross(cur), o.String()) })
	testing.SetOriginSend(chain.NewCoins())
	same("coins")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), true)
	testing.SetRealm(testing.NewUserRealm(k))
	abortsContains(t, "paused", func() { town.Prune(cross(cur), o.String()) })
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), false)
	same("paused")

	// another realm may prune (permissionless, like Settle)
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/other"))
	town.Prune(cross(cur), o.String())
	if town.GetTavern(o.String()).Dormant != 1 {
		t.Fatalf("realm caller could not prune")
	}
	po, t0 = town.GetTavern(o.String()), townTotals()
	abortsContains(t, "already dormant", func() { town.Prune(cross(cur), o.String()) })
	same("second prune")
	checkRecount(t)

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// 10 active pubs and 30 dormant ones: pruning the dormant pubs raises each
// active pub's share to that of a town without them (a 10-pub town when no
// other test's pubs exist), from the townmath pool formula.
func TestPruneRestoresShares(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour()+1, 19)
	setHour(h)

	t0 := townTotals() // other tests' pubs
	pubs := make([]address, 40)
	for i := 0; i < 40; i++ {
		pubs[i] = user(ufmt.Sprintf("pr-share-%02d", i))
		testing.SetRealm(testing.NewUserRealm(pubs[i]))
		town.CreateTavern(cross(cur), ufmt.Sprintf("Share %02d", i))
	}
	w := town.GetTavern(pubs[0].String()).Weight
	if w != expectWeight(600, town.StartRep, town.StartSeats, false) {
		t.Fatalf("setup: weight %d", w)
	}
	full := townTotals()
	if full != (totals{t0.pubs + 40, t0.farms, t0.w + 40*w, t0.price + 40*600, t0.pw + 40*600*w}) {
		t.Fatalf("setup: totals %+v from %+v", full, t0)
	}
	k, scale := town.GetPoolParams()
	shareBefore := town.PoolSharesMilli(20, []int64{full.pubs}, full.w, full.pw, w, 10000)[0]

	keeper := user("pr-share-keeper")
	testing.SetRealm(testing.NewUserRealm(keeper))
	setHour(h + 48)
	for i := 10; i < 40; i++ {
		town.Prune(cross(cur), pubs[i].String())
	}
	after := townTotals()
	if after != (totals{t0.pubs + 10, t0.farms, t0.w + 10*w, t0.price + 10*600, t0.pw + 10*600*w}) {
		t.Fatalf("totals after the prunes %+v, want the town plus 10 active pubs (from %+v)", after, t0)
	}
	shareAfter := town.PoolSharesMilli(20, []int64{after.pubs}, after.w, after.pw, w, 10000)[0]
	want := poolHourMilli(poolSlot{pubs: t0.pubs + 10, w: t0.w + 10*w, pw: t0.pw + 6000*w}, w, 20, 10000, k, scale)
	if shareAfter <= shareBefore || shareAfter != want {
		t.Fatalf("share %d milli before, %d after, want %d (larger)", shareBefore, shareAfter, want)
	}
	if t0.pubs == 0 {
		// alone: exactly a 10-pub town of equal pubs
		ten := townmath.PubShareMilli(townmath.PoolCustomersMilli(20, 10, k, scale), w, 10*w)
		if shareAfter != ten {
			t.Fatalf("share %d, a 10-pub town gives %d", shareAfter, ten)
		}
	}

	// a real settle of an active pub credits the hour after the prunes at
	// the post-prune share
	setHour(h + 49)
	before := town.GetTavern(pubs[0].String())
	v := viewPool()
	town.Settle(cross(cur), pubs[0].String())
	milli := checkSettled(t, v, before, town.GetTavern(pubs[0].String()), 24)
	slot := poolSlot{pubs: after.pubs, w: after.w, pw: after.pw}
	if last := milli[len(milli)-1]; last != poolHourMilli(slot, w, int((h+49)%24), town.EventOnDay((h+49)/24).BoostBps, k, scale) {
		t.Fatalf("hour after the prunes: share %d", last)
	}
	checkRecount(t)

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// RecountStats and RecountPriceWeight skip dormant pubs and equal the
// incremental totals through prune and rejoin sequences.
func TestRecountSkipsDormant(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour()+1, 12)
	setHour(h)

	a, b, c, f := user("pr-recount-a"), user("pr-recount-b"), user("pr-recount-c"), user("pr-recount-f")
	testing.SetRealm(testing.NewUserRealm(a))
	town.CreateTavern(cross(cur), "Recount Idle A")
	town.SetPrice(cross(cur), 500)
	testing.SetRealm(testing.NewUserRealm(b))
	town.CreateTavern(cross(cur), "Recount Idle B")
	town.Hire(cross(cur))
	testing.SetRealm(testing.NewUserRealm(c))
	town.CreateTavern(cross(cur), "Recount Idle C")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Recount Idle F")
	checkRecount(t)

	k := user("pr-recount-keeper")
	testing.SetRealm(testing.NewUserRealm(k))
	setHour(h + 48)
	town.Prune(cross(cur), a.String())
	checkRecount(t)
	town.Prune(cross(cur), b.String())
	checkRecount(t)
	abortsContains(t, "joints only", func() { town.Prune(cross(cur), f.String()) })

	setHour(h + 60)
	testing.SetRealm(testing.NewUserRealm(a))
	town.SetPrice(cross(cur), 900) // rejoins A
	checkRecount(t)
	testing.SetRealm(testing.NewUserRealm(k))
	town.Settle(cross(cur), b.String()) // dormant B: nothing
	town.Settle(cross(cur), c.String())
	checkRecount(t)

	setHour(h + 60 + 48)
	town.Prune(cross(cur), a.String())
	town.Prune(cross(cur), c.String())
	checkRecount(t)
	testing.SetRealm(testing.NewUserRealm(b))
	town.BuyGood(cross(cur), town.GoodHops, 2) // rejoins B
	testing.SetRealm(testing.NewUserRealm(c))
	town.Hire(cross(cur)) // rejoins C with a barmaid
	checkRecount(t)
	if p, _, _, _ := town.RecountStats(2000); int(p) != town.TavernCount() {
		t.Fatalf("recount saw %d pubs, TavernCount %d", p, town.TavernCount())
	}
	if town.GetTavern(a.String()).Dormant != 1 || town.GetTavern(b.String()).Dormant != 0 ||
		town.GetTavern(c.String()).Dormant != 0 {
		t.Fatalf("dormant flags wrong")
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestTotalsNeverNegativeAfterPrune(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := town.CurrentGameHour() + 1
	setHour(h)

	o := user("pr-neg")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Neg Idle")
	town.SetPrice(cross(cur), 1200)
	k := user("pr-neg-keeper")
	check := func(step string) {
		tt := townTotals()
		if tt.pubs < 0 || tt.farms < 0 || tt.w < 0 || tt.price < 0 || tt.pw < 0 {
			t.Fatalf("%s: negative totals %+v", step, tt)
		}
		if tt.pubs == 0 && (tt.w != 0 || tt.price != 0 || tt.pw != 0) {
			t.Fatalf("%s: no pubs but totals %+v", step, tt)
		}
		checkRecount(t)
	}
	for round := int64(0); round < 3; round++ {
		setHour(h + round*100 + 48)
		testing.SetRealm(testing.NewUserRealm(k))
		town.Prune(cross(cur), o.String())
		check("after prune")
		setHour(h + round*100 + 100)
		testing.SetRealm(testing.NewUserRealm(o))
		town.SetPrice(cross(cur), 200+round*500) // rejoins
		check("after rejoin")
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// Every own action refused on a dormant pub leaves it dormant: the refusal
// happens after the pub is loaded and settled, before the rejoin, so the
// pub (Dormant, LastHour, LastActionHour) and the totals are unchanged.
// (BuyGood's per-pub daily limit cannot be hit by a dormant pub: it counts
// only today's buys, and a dormant pub has not acted for 48 hours. The
// inventory-full refusals are in TestBuyListingGuards.)
func TestDormantRefusedActions(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour()+1, 3)
	setHour(h)

	f := user("pr-refuse-farm")
	a := user("pr-refuse-poor")
	b := user("pr-refuse-empty")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Refuse Farm")
	setHour(h + 24)
	town.Settle(cross(cur), f.String())
	town.ListGoods(cross(cur), town.GoodGrain, 20, 2000)
	dear := newestListing(t)
	town.ListGoods(cross(cur), town.GoodGrain, 12, 50)
	cheap := newestListing(t)
	// A: price 200 (sells little before the prune), 8 dear grain and 12
	// cheap grain bought: under the hire cost, 12 grain and no hops
	testing.SetRealm(testing.NewUserRealm(a))
	town.CreateTavern(cross(cur), "Refuse Poor")
	town.SetPrice(cross(cur), 200)
	town.BuyListing(cross(cur), dear.ID, 8)
	town.BuyListing(cross(cur), cheap.ID, 12)
	testing.SetRealm(testing.NewUserRealm(b))
	town.CreateTavern(cross(cur), "Refuse Empty")
	k := user("pr-refuse-keeper")
	testing.SetRealm(testing.NewUserRealm(k))
	setHour(h + 72)
	town.Prune(cross(cur), a.String())
	town.Prune(cross(cur), b.String())

	setHour(h + 100) // 28 dormant hours, an evening included
	a0, b0, t0 := town.GetTavern(a.String()), town.GetTavern(b.String()), townTotals()
	if a0.Dormant != 1 || b0.Dormant != 1 || a0.GoldCg >= town.HireCostCg || a0.Inv[town.GoodGrain] < town.BrewGrain ||
		a0.Inv[town.GoodHops] != 0 || b0.Inv[town.GoodGrain] != 0 {
		t.Fatalf("setup: %+v / %+v", *a0, *b0)
	}
	check := func(step string) {
		t.Helper()
		if !sameFull(a0, town.GetTavern(a.String())) || !sameFull(b0, town.GetTavern(b.String())) || townTotals() != t0 {
			t.Fatalf("refused %s changed a dormant pub or the totals", step)
		}
	}
	testing.SetRealm(testing.NewUserRealm(a))
	abortsContains(t, "price must be", func() { town.SetPrice(cross(cur), 1300) })
	check("SetPrice")
	abortsContains(t, "not enough gold", func() { town.Hire(cross(cur)) })
	check("Hire")
	abortsContains(t, "not enough hops", func() { town.Brew(cross(cur)) })
	check("Brew without hops")
	// 100 hops cost at least 29900 cg
	abortsContains(t, "not enough gold", func() { town.BuyGood(cross(cur), town.GoodHops, 100) })
	check("BuyGood")
	left, _ := town.GetListing(dear.ID)
	q := a0.GoldCg/2000 + 1
	if q > left.Qty {
		t.Fatalf("setup: %d dear grain left, need %d", left.Qty, q)
	}
	abortsContains(t, "not enough gold", func() { town.BuyListing(cross(cur), dear.ID, q) })
	check("BuyListing over the gold")
	abortsContains(t, "quantity must be 1 to what the listing has left", func() { town.BuyListing(cross(cur), dear.ID, left.Qty+1) })
	check("BuyListing over the remaining")
	testing.SetRealm(testing.NewUserRealm(b))
	abortsContains(t, "not enough grain", func() { town.Brew(cross(cur)) })
	check("Brew without grain")
	checkRecount(t)

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// BuyListing is an own action: it rejoins a dormant pub with no credit for
// the dormant hours.
func TestBuyListingRejoins(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour()+1, 3)
	setHour(h)

	f := user("pr-bl-farm")
	p := user("pr-bl-pub")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Rejoin Farm")
	setHour(h + 24)
	town.Settle(cross(cur), f.String())
	town.ListGoods(cross(cur), town.GoodGrain, 30, 90)
	l := newestListing(t)
	testing.SetRealm(testing.NewUserRealm(p))
	town.CreateTavern(cross(cur), "Rejoin Lister")
	k := user("pr-bl-keeper")
	testing.SetRealm(testing.NewUserRealm(k))
	setHour(h + 72)
	town.Settle(cross(cur), p.String())
	t0, g0 := townTotals(), town.GetTavern(p.String())
	town.Prune(cross(cur), p.String())
	if townTotals() != (totals{t0.pubs - 1, t0.farms, t0.w - g0.Weight, t0.price - g0.PriceCg, t0.pw - g0.PriceCg*g0.Weight}) {
		t.Fatalf("prune deltas")
	}

	now := h + 100 // dormant hours include an evening
	setHour(now)
	s0 := town.GetTavern(f.String())
	testing.SetRealm(testing.NewUserRealm(p))
	town.BuyListing(cross(cur), l.ID, 10)
	// the buy moves no weight: the totals are those before the prune
	if got := townTotals(); got != t0 {
		t.Fatalf("totals %+v, want those before the prune %+v", got, t0)
	}
	a := town.GetTavern(p.String())
	if a.Dormant != 0 || a.LastActionHour != now || a.LastHour != now || a.GoldCg != g0.GoldCg-900 ||
		a.Stock != g0.Stock || a.Rep != g0.Rep || a.SeasonScore != g0.SeasonScore || a.Carry != g0.Carry ||
		a.Inv[town.GoodGrain] != g0.Inv[town.GoodGrain]+10 || a.Weight != g0.Weight {
		t.Fatalf("after the rejoining buy: %+v (before the prune %+v)", *a, *g0)
	}
	fee := townmath.MulBps(900, town.ListingFeeBps)
	if s := town.GetTavern(f.String()); s.GoldCg != s0.GoldCg+900-fee {
		t.Fatalf("seller gold %d -> %d", s0.GoldCg, s.GoldCg)
	}
	checkRecount(t)
	checkGold(t, "rejoining buy")
	// idle again 48 hours later: prunable again (and the town is left as
	// it was, without this pub in the totals)
	testing.SetRealm(testing.NewUserRealm(k))
	setHour(now + town.IdleAfterHours)
	town.Prune(cross(cur), p.String())
	checkRecount(t)

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// The owner's own Settle is an own action: it resets the idle clock and
// rejoins a dormant pub once. A third party's or a realm's Settle does
// neither.
func TestOwnerSettleCountsAsAction(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour()+1, 3)
	setHour(h)

	o := user("pr-self-settle")
	k := user("pr-self-keeper")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Self Settle")
	setHour(h + 40)
	town.Settle(cross(cur), o.String())
	if g := town.GetTavern(o.String()); g.LastActionHour != h+40 || g.LastHour != h+40 {
		t.Fatalf("own settle: last action %d last hour %d", g.LastActionHour, g.LastHour)
	}
	testing.SetRealm(testing.NewUserRealm(k))
	setHour(h + 48)
	abortsContains(t, "town: not idle", func() { town.Prune(cross(cur), o.String()) })
	setHour(h + 88)
	town.Settle(cross(cur), o.String())
	t0, g0 := townTotals(), town.GetTavern(o.String())
	town.Prune(cross(cur), o.String())

	// a realm's settle does not rejoin
	setHour(h + 120)
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/other"))
	town.Settle(cross(cur), o.String())
	if g := town.GetTavern(o.String()); g.Dormant != 1 || g.LastActionHour != h+40 || g.LastHour != h+120 {
		t.Fatalf("realm settle: %+v", *g)
	}
	testing.SetRealm(testing.NewUserRealm(k))
	town.Settle(cross(cur), o.String())
	if g := town.GetTavern(o.String()); g.Dormant != 1 || g.LastActionHour != h+40 {
		t.Fatalf("third-party settle rejoined: %+v", *g)
	}

	setHour(h + 121)
	testing.SetRealm(testing.NewUserRealm(o))
	town.Settle(cross(cur), o.String())
	if got := townTotals(); got != t0 {
		t.Fatalf("totals %+v, want those before the prune %+v", got, t0)
	}
	a := town.GetTavern(o.String())
	if a.Dormant != 0 || a.LastActionHour != h+121 || a.LastHour != h+121 || a.GoldCg != g0.GoldCg ||
		a.Stock != g0.Stock || a.Rep != g0.Rep || a.SeasonScore != g0.SeasonScore || a.Weight != g0.Weight {
		t.Fatalf("own settle rejoin: %+v (before the prune %+v)", *a, *g0)
	}
	town.Settle(cross(cur), o.String()) // again: no second rejoin
	if townTotals() != t0 {
		t.Fatalf("a second own settle moved the totals")
	}
	testing.SetRealm(testing.NewUserRealm(k))
	setHour(h + 121 + 47)
	abortsContains(t, "town: not idle", func() { town.Prune(cross(cur), o.String()) })
	setHour(h + 121 + 48)
	town.Prune(cross(cur), o.String()) // leaves the town as it was
	checkRecount(t)

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}
