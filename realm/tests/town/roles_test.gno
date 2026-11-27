package town_test

import (
	"chain"
	"testing"
	"time"

	"gno.land/p/joint/townmath"
	town "gno.land/r/joint/town"
)

// Roles: pubs and farms share one business tree (one per address), and the
// town keeps incremental totals of pub weight and price.

// sameBusiness is sameTavern plus the role, farm and weight fields.
func sameBusiness(a, b *town.Tavern) bool {
	return sameTavern(a, b) && a.Role == b.Role && a.Plots == b.Plots &&
		a.Weight == b.Weight && a.Carry == b.Carry && a.AdLevel == b.AdLevel &&
		a.AdEndHour == b.AdEndHour
}

// expectWeight is the weight the realm must give a pub: the fixed reference
// price, no ad, and the barmaid staff factor.
func expectWeight(priceCg, rep, seats int64, barmaid bool) int64 {
	staff := int64(10000)
	if barmaid {
		staff = 12500
	}
	return townmath.PubWeight(townmath.WeightIn{
		PriceCg:  priceCg,
		MarketCg: town.ReferencePriceCg,
		Rep:      rep,
		Seats:    seats,
		StaffBps: staff,
		AdBps:    10000,
	})
}

// checkRecount fails unless the incremental totals equal a full recount.
func checkRecount(t *testing.T) {
	t.Helper()
	p, f, w, pr := town.TownStats()
	rp, rf, rw, rpr := town.RecountStats(2000)
	if p != rp || f != rf || w != rw || pr != rpr {
		t.Fatalf("TownStats = (%d %d %d %d), recount = (%d %d %d %d)", p, f, w, pr, rp, rf, rw, rpr)
	}
	if pw, rpw := town.TownPriceWeight(), town.RecountPriceWeight(2000); pw != rpw {
		t.Fatalf("TownPriceWeight = %d, recount = %d", pw, rpw)
	}
}

func TestCreateFarmOK(cur realm, t *testing.T) {
	now := town.CurrentGameHour()
	count := town.TavernCount()
	_, farms0, _, _ := town.TownStats()
	fa := user("farm-ok")
	testing.SetRealm(testing.NewUserRealm(fa))
	town.CreateFarm(cross(cur), "Green Acres")

	g := town.GetTavern(fa.String())
	if g == nil {
		t.Fatalf("farm not stored")
	}
	if g.Owner != fa || g.Name != "Green Acres" || g.Role != town.RoleFarm ||
		g.GoldCg != town.GetParams().StartGoldCg || g.Plots != town.FarmStartPlots ||
		g.Inv != [4]int64{0, town.FarmStartGrain, 0, 0} || g.Seats != 0 || g.Stock != 0 ||
		g.PriceCg != 0 || g.Rep != town.StartRep || g.LastHour != now || g.Weight != 0 ||
		g.Carry != 0 || g.AdLevel != 0 || g.AdEndHour != 0 || g.HasBarmaid || g.HasNeon ||
		g.ProfitTodayCg != 0 || g.SeasonProfitCg != 0 || g.SeasonScore != 0 ||
		g.LastTaxDay != 0 || g.ScoreDayStart != 0 || g.Crop != townmath.CropGrain {
		t.Fatalf("farm = %+v", *g)
	}
	if town.RoleFarm != 1 || town.RolePub != 0 || town.FarmStartPlots != 1 || town.FarmStartGrain != 6 ||
		town.ReferencePriceCg != 600 || town.FarmStartPlots > townmath.MaxFarmPlots {
		t.Fatalf("role constants changed")
	}
	// TavernCount counts joints only: a farm leaves it unchanged
	pubs, farms, _, _ := town.TownStats()
	if town.TavernCount() != count || int(pubs) != count || farms != farms0+1 {
		t.Fatalf("pub count %d (want %d), stats pubs %d farms %d (want farms %d)",
			town.TavernCount(), count, pubs, farms, farms0+1)
	}
	checkRecount(t)
}

func TestCreateTavernSetsRoleAndWeight(cur realm, t *testing.T) {
	o := user("pub-role")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Role Inn")
	g := town.GetTavern(o.String())
	if g.Role != town.RolePub || g.Plots != 0 || g.Carry != 0 || g.AdLevel != 0 || g.AdEndHour != 0 ||
		g.Weight != expectWeight(600, 360, 5, false) || g.Weight <= 0 {
		t.Fatalf("pub = %+v", *g)
	}
}

func TestOneBusinessPerAddress(cur realm, t *testing.T) {
	// farm after tavern
	a := user("one-biz-pub")
	testing.SetRealm(testing.NewUserRealm(a))
	town.CreateTavern(cross(cur), "Pub First")
	before := town.GetTavern(a.String())
	count := town.TavernCount()
	p0, f0, w0, pr0 := town.TownStats()
	abortsContains(t, "already has a joint or farm", func() { town.CreateFarm(cross(cur), "Then Farm") })
	if !sameBusiness(before, town.GetTavern(a.String())) || town.TavernCount() != count {
		t.Fatalf("farm after tavern changed state")
	}

	// tavern after farm, farm twice
	b := user("one-biz-farm")
	testing.SetRealm(testing.NewUserRealm(b))
	town.CreateFarm(cross(cur), "Farm First")
	fb := town.GetTavern(b.String())
	count = town.TavernCount()
	p1, f1, w1, pr1 := town.TownStats()
	if p1 != p0 || f1 != f0+1 || w1 != w0 || pr1 != pr0 {
		t.Fatalf("farm create changed pub totals")
	}
	abortsContains(t, "already has a joint or farm", func() { town.CreateTavern(cross(cur), "Then Pub") })
	abortsContains(t, "already has a joint or farm", func() { town.CreateFarm(cross(cur), "Farm Again") })
	if !sameBusiness(fb, town.GetTavern(b.String())) || town.TavernCount() != count {
		t.Fatalf("second business changed state")
	}
	p2, f2, w2, pr2 := town.TownStats()
	if p2 != p1 || f2 != f1 || w2 != w1 || pr2 != pr1 {
		t.Fatalf("aborted creates changed totals")
	}
	checkRecount(t)
}

func TestCreateFarmGuards(cur realm, t *testing.T) {
	count := town.TavernCount()
	p0, f0, w0, pr0 := town.TownStats()

	c := user("farm-guard")
	testing.SetRealm(testing.NewUserRealm(c))
	bad := []string{"ab", "abcdefghijklmnopqrstuvwxy", "Caf\xc3\xa9 Farm", "", "new\nline"}
	for _, n := range bad {
		abortsContains(t, "name must be", func() { town.CreateFarm(cross(cur), n) })
	}

	testing.SetOriginSend(chain.NewCoins(chain.NewCoin("ugnot", 1000000)))
	abortsContains(t, "no coins", func() { town.CreateFarm(cross(cur), "Paid Farm") })
	testing.SetOriginSend(chain.NewCoins())

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), true)
	testing.SetRealm(testing.NewUserRealm(c))
	abortsContains(t, "paused", func() { town.CreateFarm(cross(cur), "Paused Farm") })
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), false)

	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/other"))
	abortsContains(t, "user call", func() { town.CreateFarm(cross(cur), "Proxy Farm") })
	if town.GetTavern(chain.PackageAddress("gno.land/r/dev/other").String()) != nil {
		t.Fatalf("realm caller got a farm")
	}

	if town.GetTavern(c.String()) != nil || town.TavernCount() != count {
		t.Fatalf("state changed after guarded aborts")
	}
	p1, f1, w1, pr1 := town.TownStats()
	if p1 != p0 || f1 != f0 || w1 != w0 || pr1 != pr0 {
		t.Fatalf("totals changed after guarded aborts")
	}
}

// A MsgRun script runs as an ephemeral code package (gno.land/e/<addr>/run),
// not a direct user call. testing.NewCodeRealm accepts only r/ paths, so a
// code realm stands in for it: both must abort.
func TestCreateFromCodeCallerAborts(cur realm, t *testing.T) {
	r := user("run-caller")
	runPath := "gno.land/r/dev/run"
	count := town.TavernCount()
	testing.SetRealm(testing.NewCodeRealm(runPath))
	abortsContains(t, "user call", func() { town.CreateFarm(cross(cur), "Run Farm") })
	abortsContains(t, "user call", func() { town.CreateTavern(cross(cur), "Run Inn") })
	if town.TavernCount() != count || town.GetTavern(chain.PackageAddress(runPath).String()) != nil ||
		town.GetTavern(r.String()) != nil {
		t.Fatalf("run caller created a business")
	}
}

func TestPubOnlyActionsRejectFarm(cur realm, t *testing.T) {
	fa := user("farm-pubonly")
	testing.SetRealm(testing.NewUserRealm(fa))
	town.CreateFarm(cross(cur), "Only Crops")
	before := town.GetTavern(fa.String())
	p0, f0, w0, pr0 := town.TownStats()

	abortsContains(t, "town: joints only", func() { town.SetPrice(cross(cur), 800) })
	abortsContains(t, "town: joints only", func() { town.Hire(cross(cur)) })
	abortsContains(t, "town: joints only", func() { town.Brew(cross(cur)) })
	abortsContains(t, "town: joints only", func() { town.BuyGood(cross(cur), town.GoodGrain, 1) })

	after := town.GetTavern(fa.String())
	if !sameBusiness(before, after) {
		t.Fatalf("farm changed: %+v -> %+v", *before, *after)
	}
	p1, f1, w1, pr1 := town.TownStats()
	if p1 != p0 || f1 != f0 || w1 != w0 || pr1 != pr0 {
		t.Fatalf("totals changed after pub-only aborts")
	}
}

func TestTownStatsTrackCreates(cur realm, t *testing.T) {
	p0, f0, w0, pr0 := town.TownStats()
	o := user("stats-pub")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Stats Inn")
	w := town.GetTavern(o.String()).Weight
	if w != expectWeight(600, 360, 5, false) {
		t.Fatalf("weight %d, want %d", w, expectWeight(600, 360, 5, false))
	}
	p1, f1, w1, pr1 := town.TownStats()
	if p1 != p0+1 || f1 != f0 || w1 != w0+w || pr1 != pr0+600 {
		t.Fatalf("after pub: (%d %d %d %d) from (%d %d %d %d)", p1, f1, w1, pr1, p0, f0, w0, pr0)
	}

	fa := user("stats-farm")
	testing.SetRealm(testing.NewUserRealm(fa))
	town.CreateFarm(cross(cur), "Stats Farm")
	p2, f2, w2, pr2 := town.TownStats()
	if p2 != p1 || f2 != f1+1 || w2 != w1 || pr2 != pr1 {
		t.Fatalf("after farm: (%d %d %d %d) from (%d %d %d %d)", p2, f2, w2, pr2, p1, f1, w1, pr1)
	}
	checkRecount(t)
}

func TestTownStatsNeverNegative(cur realm, t *testing.T) {
	p, f, w, pr := town.TownStats()
	if p < 0 || f < 0 || w < 0 || pr < 0 {
		t.Fatalf("negative stats (%d %d %d %d)", p, f, w, pr)
	}
	o := user("neg-pub")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Cheap Inn")
	town.SetPrice(cross(cur), 1200)
	town.SetPrice(cross(cur), 200)
	p, f, w, pr = town.TownStats()
	if p < 1 || f < 0 || w < 0 || pr < 200 {
		t.Fatalf("stats (%d %d %d %d)", p, f, w, pr)
	}
}

func TestTotalsFollowPriceAndHire(cur realm, t *testing.T) {
	o := user("totals-pub")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Totals Inn")
	_, _, w0, pr0 := town.TownStats()

	town.SetPrice(cross(cur), 800)
	_, _, w1, pr1 := town.TownStats()
	dw := expectWeight(800, 360, 5, false) - expectWeight(600, 360, 5, false)
	if w1-w0 != dw || pr1-pr0 != 200 {
		t.Fatalf("price 600->800: weight delta %d (want %d), price delta %d (want 200)", w1-w0, dw, pr1-pr0)
	}
	if town.GetTavern(o.String()).Weight != expectWeight(800, 360, 5, false) {
		t.Fatalf("stored weight not updated by SetPrice")
	}

	town.Hire(cross(cur))
	_, _, w2, pr2 := town.TownStats()
	dh := expectWeight(800, 360, 5, true) - expectWeight(800, 360, 5, false)
	if dh == 0 || w2-w1 != dh || pr2 != pr1 {
		t.Fatalf("hire: weight delta %d (want %d), price delta %d (want 0)", w2-w1, dh, pr2-pr1)
	}
	if town.GetTavern(o.String()).Weight != expectWeight(800, 360, 5, true) {
		t.Fatalf("stored weight not updated by Hire")
	}
	checkRecount(t)
}

func TestFarmNeverWeighs(cur realm, t *testing.T) {
	fa := user("farm-weight")
	testing.SetRealm(testing.NewUserRealm(fa))
	_, _, w0, pr0 := town.TownStats()
	town.CreateFarm(cross(cur), "Weightless")
	ctx := testing.GetContext()
	ctx.Time = time.Unix(hourUnix(town.CurrentGameHour()+3), 0)
	testing.SetContext(ctx)
	town.Settle(cross(cur), fa.String())
	_, _, w1, pr1 := town.TownStats()
	if town.GetTavern(fa.String()).Weight != 0 || w1 != w0 || pr1 != pr0 {
		t.Fatalf("farm weighed: weight %d, totals %d->%d, %d->%d",
			town.GetTavern(fa.String()).Weight, w0, w1, pr0, pr1)
	}
}

func TestRecountMatchesIncremental(cur realm, t *testing.T) {
	a := user("recount-a")
	b := user("recount-b")
	c := user("recount-c")
	testing.SetRealm(testing.NewUserRealm(a))
	town.CreateTavern(cross(cur), "Recount A")
	checkRecount(t)
	town.SetPrice(cross(cur), 450)
	testing.SetRealm(testing.NewUserRealm(b))
	town.CreateTavern(cross(cur), "Recount B")
	town.Hire(cross(cur))
	town.SetPrice(cross(cur), 1100)
	testing.SetRealm(testing.NewUserRealm(c))
	town.CreateFarm(cross(cur), "Recount C")
	checkRecount(t)

	// let a full game day pass: A (price 450, 18 ale, no brewing) sells out
	// and turns customers away, so settlement must move its reputation
	start := town.CurrentGameHour()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(hourUnix(start+24), 0)
	testing.SetContext(ctx)
	repA := town.GetTavern(a.String()).Rep
	town.Settle(cross(cur), a.String())
	town.Settle(cross(cur), b.String())
	town.Settle(cross(cur), c.String())
	ga := town.GetTavern(a.String())
	if ga.Rep == repA {
		t.Fatalf("setup: rep of A did not move (%d), the recount check proves nothing", repA)
	}
	if ga.Weight != expectWeight(ga.PriceCg, ga.Rep, ga.Seats, ga.HasBarmaid) {
		t.Fatalf("A weight %d stale after settle (rep %d)", ga.Weight, ga.Rep)
	}
	checkRecount(t)

	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(start+30), 0)
	testing.SetContext(ctx)
	testing.SetRealm(testing.NewUserRealm(a))
	town.SetPrice(cross(cur), 700)
	testing.SetRealm(testing.NewUserRealm(b))
	town.SetPrice(cross(cur), 300)
	checkRecount(t)
}

func TestRecountStatsLimitClamp(cur realm, t *testing.T) {
	o := user("clamp-pub")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Clamp Inn")
	// a limit of 1 (and anything below, clamped to 1) visits exactly the
	// business that sorts first, whatever it is: an active pub, a dormant
	// pub (not in the totals) or a farm
	first := town.BusinessOwners(0, 1)
	if len(first) != 1 {
		t.Fatalf("BusinessOwners(0, 1) = %v", first)
	}
	g := town.GetTavern(first[0])
	var wp, wf, ww, wpr, wpw int64
	switch {
	case g.Role == town.RoleFarm:
		wf = 1
	case g.Dormant == 0:
		wp, ww, wpr = 1, expectWeight(g.PriceCg, g.Rep, g.Seats, g.HasBarmaid), g.PriceCg
		wpw = wpr * ww
	}
	for _, l := range []int{0, -5, 1} {
		p, f, w, pr := town.RecountStats(l)
		if p != wp || f != wf || w != ww || pr != wpr || p+f > 1 {
			t.Fatalf("RecountStats(%d) = (%d %d %d %d), want the first business %s (%d %d %d %d)",
				l, p, f, w, pr, first[0], wp, wf, ww, wpr)
		}
		if got := town.RecountPriceWeight(l); got != wpw {
			t.Fatalf("RecountPriceWeight(%d) = %d, want %d", l, got, wpw)
		}
	}
	p0, f0, w0, pr0 := town.RecountStats(2000)
	p1, f1, w1, pr1 := town.RecountStats(5000)
	if p0 != p1 || f0 != f1 || w0 != w1 || pr0 != pr1 {
		t.Fatalf("RecountStats(5000) != RecountStats(2000)")
	}
	if int(p0) != town.TavernCount() {
		t.Fatalf("recount saw %d pubs, TavernCount %d", p0, town.TavernCount())
	}
}

// Settle on a farm harvests (it used to be a documented no-op before farm
// settlement existed): 40 game days later it credits the last 24 hours of
// the crop, with the day events it seeds, and keeps the pub settle guards.
func TestSettleFarmHarvests(cur realm, t *testing.T) {
	fa := user("farm-settle")
	testing.SetRealm(testing.NewUserRealm(fa))
	town.CreateFarm(cross(cur), "Sleepy Farm")
	before := town.GetTavern(fa.String())

	// a far future day no call has seeded: settling the farm seeds it
	h := town.CurrentGameHour() + 24*40
	ctx := testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)
	if _, ok := town.DaySeed(h / 24); ok {
		t.Fatalf("day already seeded")
	}
	keeper := user("farm-settle-keeper")
	testing.SetRealm(testing.NewUserRealm(keeper))
	town.Settle(cross(cur), fa.String())
	if _, ok := town.DaySeed(h / 24); !ok {
		t.Fatalf("farm settle did not seed the day")
	}
	after := town.GetTavern(fa.String())
	made, want, wc := expectHarvest(before.Plots, before.Crop, before.Inv[town.GoodGrain], before.Carry, h-24, h)
	if made <= 0 || after.Inv[town.GoodGrain] != want || after.LastHour != h || after.Carry != wc {
		t.Fatalf("farm settle: grain %d (want %d), last hour %d (want %d)",
			after.Inv[town.GoodGrain], want, after.LastHour, h)
	}
	settled := after

	// the same guards as a pub settle
	testing.SetOriginSend(chain.NewCoins(chain.NewCoin("ugnot", 1)))
	abortsContains(t, "no coins", func() { town.Settle(cross(cur), fa.String()) })
	testing.SetOriginSend(chain.NewCoins())
	abortsContains(t, "no tavern", func() { town.Settle(cross(cur), user("farm-settle-nobody").String()) })
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), true)
	testing.SetRealm(testing.NewUserRealm(keeper))
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+3), 0)
	testing.SetContext(ctx)
	abortsContains(t, "paused", func() { town.Settle(cross(cur), fa.String()) })
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), false)
	if !sameBusiness(settled, town.GetTavern(fa.String())) {
		t.Fatalf("farm changed after guarded settles")
	}
}
