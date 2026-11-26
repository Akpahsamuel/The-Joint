package town_test

import (
	"chain"
	"testing"
	"time"

	"gno.land/p/tavern/townmath"
	town "gno.land/r/tavern/town"
)

// Farm harvest: a farm grows its crop lazily over the game hours it missed,
// at most 24 of them per settle, split by game day so each day's event
// (a shortage halves the yield) applies to its own hours.

// sameAll is sameBusiness plus the farm and Town Farm fields.
func sameAll(a, b *town.Tavern) bool {
	return sameBusiness(a, b) && a.Crop == b.Crop && a.TFDay == b.TFDay &&
		a.TFSold == b.TFSold && a.TFBought == b.TFBought
}

// cropGood is the inventory slot a crop fills.
func cropGood(crop int64) int {
	if crop == townmath.CropHops {
		return town.GoodHops
	}
	return town.GoodGrain
}

// farmYieldBps is the yield of a game day: FarmShortageYieldBps on a
// shortage day, else 10000.
func farmYieldBps(day int64) int64 {
	if town.EventOnDay(day).Kind == townmath.EventShortage {
		return town.FarmShortageYieldBps
	}
	return 10000
}

// expectHarvest returns what a farm with plots of crop, stock and carry
// (1/10000 units) makes for the hours lastHour+1..now (at most the last 24),
// split at day boundaries with each day's stored event, the stock after and
// the carry after. Day seeds must already be stored (call it after the settle).
func expectHarvest(plots, crop, stock, carry, lastHour, now int64) (made, after, carryAfter int64) {
	if lastHour >= now {
		return 0, stock, carry
	}
	hours := now - lastHour
	if hours > 24 {
		hours = 24
	}
	h := now - hours + 1
	after = stock
	carryAfter = carry
	for seg := 0; seg < 3 && h <= now; seg++ {
		day := h / 24
		end := day*24 + 23
		if end > now {
			end = now
		}
		var m int64
		m, after, carryAfter = townmath.HarvestCarry(plots, int(crop), end-h+1, after, town.FarmStorageCap, farmYieldBps(day), carryAfter)
		made += m
		h = end + 1
	}
	return made, after, carryAfter
}

func TestFarmConstants(cur realm, t *testing.T) {
	if town.FarmStorageCap != 120 || town.FarmShortageYieldBps != 5000 ||
		townmath.CropGrain != 0 || townmath.CropHops != 1 {
		t.Fatalf("farm constants changed")
	}
}

func TestSetCropFarmOnly(cur realm, t *testing.T) {
	p := user("crop-pub")
	testing.SetRealm(testing.NewUserRealm(p))
	town.CreateTavern(cross(cur), "Crop Inn")
	pb := town.GetTavern(p.String())
	abortsContains(t, "town: farms only", func() { town.SetCrop(cross(cur), townmath.CropHops) })
	abortsContains(t, "town: farms only", func() { town.SetCrop(cross(cur), townmath.CropGrain) })
	if !sameAll(pb, town.GetTavern(p.String())) {
		t.Fatalf("pub changed after SetCrop")
	}

	f := user("crop-farm")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Crop Farm")
	fb := town.GetTavern(f.String())
	if fb.Crop != townmath.CropGrain {
		t.Fatalf("new farm crop %d, want grain", fb.Crop)
	}
	for _, c := range []int{2, -1, 7, 1 << 30} {
		abortsContains(t, "crop must be", func() { town.SetCrop(cross(cur), c) })
	}
	testing.SetOriginSend(chain.NewCoins(chain.NewCoin("ugnot", 1)))
	abortsContains(t, "no coins", func() { town.SetCrop(cross(cur), townmath.CropHops) })
	testing.SetOriginSend(chain.NewCoins())
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), true)
	testing.SetRealm(testing.NewUserRealm(f))
	abortsContains(t, "paused", func() { town.SetCrop(cross(cur), townmath.CropHops) })
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), false)
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/other"))
	abortsContains(t, "user call", func() { town.SetCrop(cross(cur), townmath.CropHops) })
	if !sameAll(fb, town.GetTavern(f.String())) {
		t.Fatalf("farm changed after bad SetCrop: %+v", *town.GetTavern(f.String()))
	}

	testing.SetRealm(testing.NewUserRealm(f))
	town.SetCrop(cross(cur), townmath.CropHops)
	if g := town.GetTavern(f.String()); g.Crop != townmath.CropHops || g.Inv != fb.Inv {
		t.Fatalf("after SetCrop(hops): %+v", *g)
	}
	town.SetCrop(cross(cur), townmath.CropGrain)
	if town.GetTavern(f.String()).Crop != townmath.CropGrain {
		t.Fatalf("SetCrop(grain) not stored")
	}
}

// SetCrop settles first: the hours before it harvest the old crop, the
// hours after it the new one.
func TestSetCropSettlesOldCropFirst(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := (town.CurrentGameHour()/24+1)*24 + 1

	f := user("crop-switch")
	testing.SetRealm(testing.NewUserRealm(f))
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)
	town.CreateFarm(cross(cur), "Switch Farm")
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+5), 0)
	testing.SetContext(ctx)
	town.SetCrop(cross(cur), townmath.CropHops)
	g := town.GetTavern(f.String())
	// a crop change drops the fraction of the old crop (Carry back to 0)
	mg, ag, _ := expectHarvest(1, townmath.CropGrain, town.FarmStartGrain, 0, h, h+5)
	if mg <= 0 || g.Inv[town.GoodGrain] != ag || g.Inv[town.GoodHops] != 0 || g.LastHour != h+5 || g.Carry != 0 {
		t.Fatalf("after 5 h of grain then SetCrop: %+v (want grain %d)", *g, ag)
	}
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+9), 0)
	testing.SetContext(ctx)
	town.Settle(cross(cur), f.String())
	g = town.GetTavern(f.String())
	mh, ah, ch := expectHarvest(1, townmath.CropHops, 0, 0, h+5, h+9)
	if mh <= 0 || g.Inv[town.GoodHops] != ah || g.Inv[town.GoodGrain] != ag || g.Carry != ch {
		t.Fatalf("after 4 h of hops: %+v (want hops %d grain %d)", *g, ah, ag)
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestFarmHarvestsOverTime(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := (town.CurrentGameHour()/24+1)*24 + 1 // hour 1 of a fresh day

	// step to a day that is not a shortage day (a keeper's settle seeds it)
	k := user("harvest-keeper")
	testing.SetRealm(testing.NewUserRealm(k))
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)
	town.CreateTavern(cross(cur), "Keeper Inn")
	quiet := false
	for d := 0; d < 40; d++ {
		ctx = testing.GetContext()
		ctx.Time = time.Unix(hourUnix(h), 0)
		testing.SetContext(ctx)
		town.Settle(cross(cur), k.String())
		if town.EventToday().Kind != townmath.EventShortage {
			quiet = true
			break
		}
		h += 24
	}
	if !quiet {
		t.Fatalf("setup: 40 shortage days in a row")
	}

	f := user("harvest-farm")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Harvest Farm")
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+10), 0)
	testing.SetContext(ctx)
	town.Settle(cross(cur), f.String())
	g := town.GetTavern(f.String())
	if g.Inv[town.GoodGrain] != town.FarmStartGrain+30 || g.LastHour != h+10 {
		t.Fatalf("after 10 h: grain %d (want %d), last hour %d (want %d)",
			g.Inv[town.GoodGrain], town.FarmStartGrain+30, g.LastHour, h+10)
	}
	// 5 more days: at least 36 a day even on shortage days, so it stops at the cap
	for d := int64(1); d <= 5; d++ {
		ctx = testing.GetContext()
		ctx.Time = time.Unix(hourUnix(h+10+d*24), 0)
		testing.SetContext(ctx)
		before := town.GetTavern(f.String())
		town.Settle(cross(cur), f.String())
		g = town.GetTavern(f.String())
		_, want, wc := expectHarvest(1, townmath.CropGrain, before.Inv[town.GoodGrain], before.Carry, before.LastHour, g.LastHour)
		if g.Inv[town.GoodGrain] != want || g.Carry != wc {
			t.Fatalf("day %d: grain %d, want %d", d, g.Inv[town.GoodGrain], want)
		}
	}
	if g.Inv[town.GoodGrain] != town.FarmStorageCap {
		t.Fatalf("grain %d, want the cap %d", g.Inv[town.GoodGrain], town.FarmStorageCap)
	}
	if g.Inv[town.GoodHops] != 0 || g.Inv[town.GoodAle] != 0 || g.Inv[town.GoodMead] != 0 {
		t.Fatalf("grain farm grew another good: %v", g.Inv)
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestFarmAbandonedCapsAt24Hours(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := town.CurrentGameHour()

	f := user("abandoned-farm")
	testing.SetRealm(testing.NewUserRealm(f))
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)
	town.CreateFarm(cross(cur), "Lost Farm")
	before := town.GetTavern(f.String())
	now := h + 1000
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(now), 0)
	testing.SetContext(ctx)
	town.Settle(cross(cur), f.String())
	g := town.GetTavern(f.String())
	made, want, wc := expectHarvest(1, townmath.CropGrain, town.FarmStartGrain, 0, now-24, now)
	if made <= 0 || g.Inv[town.GoodGrain] != want || g.LastHour != now || g.Carry != wc {
		t.Fatalf("1000 h later: grain %d (want %d, made %d), last hour %d (want %d)",
			g.Inv[town.GoodGrain], want, made, g.LastHour, now)
	}
	if made > 72 {
		t.Fatalf("made %d is more than 24 hours give", made)
	}
	// Harvest is also the farm's season production. The score fields move
	// with it; everything else must not.
	if g.SeasonProd != made {
		t.Fatalf("season production %d, harvested %d", g.SeasonProd, made)
	}
	g.Inv = before.Inv
	g.LastHour = before.LastHour
	g.Carry = before.Carry
	g.SeasonProd = before.SeasonProd
	g.SeasonScore = before.SeasonScore
	g.ScoreDayStart = before.ScoreDayStart
	g.ScoreGen = before.ScoreGen
	if !sameAll(before, g) {
		t.Fatalf("settle changed another field: %+v -> %+v", *before, *g)
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestFarmSettleIdempotentSameHour(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := town.CurrentGameHour()

	f := user("idem-farm")
	testing.SetRealm(testing.NewUserRealm(f))
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)
	town.CreateFarm(cross(cur), "Idem Farm")
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+7), 0)
	testing.SetContext(ctx)
	town.Settle(cross(cur), f.String())
	once := town.GetTavern(f.String())
	supply := town.MarketSupply(town.GoodGrain)
	if once.LastHour != h+7 || once.Inv[town.GoodGrain] <= town.FarmStartGrain {
		t.Fatalf("setup: first settle %+v", *once)
	}
	// later in the same hour, then a clock behind LastHour: nothing credited
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+7)+9, 0)
	testing.SetContext(ctx)
	town.Settle(cross(cur), f.String())
	town.Settle(cross(cur), f.String())
	if !sameAll(once, town.GetTavern(f.String())) || town.MarketSupply(town.GoodGrain) != supply {
		t.Fatalf("same-hour settle changed state")
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestFarmShortageHalvesYield(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := (town.CurrentGameHour()/24+1)*24 + 1

	k := user("shortage-keeper")
	testing.SetRealm(testing.NewUserRealm(k))
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)
	town.CreateTavern(cross(cur), "Short Inn")
	found := false
	for d := 0; d < 80; d++ {
		ctx = testing.GetContext()
		ctx.Time = time.Unix(hourUnix(h), 0)
		testing.SetContext(ctx)
		town.Settle(cross(cur), k.String())
		if town.EventToday().Kind == townmath.EventShortage {
			found = true
			break
		}
		h += 24
	}
	if !found {
		t.Fatalf("setup: no shortage day within 80 days")
	}
	f := user("shortage-farm")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Dry Farm")
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+10), 0)
	testing.SetContext(ctx)
	town.Settle(cross(cur), f.String())
	g := town.GetTavern(f.String())
	normal := int64(10 * townmath.GrainPerPlotHour)
	want := townmath.MulBps(normal, town.FarmShortageYieldBps)
	if want != 15 || g.Inv[town.GoodGrain] != town.FarmStartGrain+want {
		t.Fatalf("shortage harvest: grain %d, want %d", g.Inv[town.GoodGrain], town.FarmStartGrain+want)
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// A 24-hour settle from hour 12 of one day to hour 12 of the next uses each
// day's event for its own hours. Each try opens a new farm at hour 12 of a
// day and settles yesterday's farm, until two neighbouring days differ.
func TestFarmSettleSplitsDaysByEvent(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := (town.CurrentGameHour()/24+1)*24 + 12

	differ := false
	var prev address
	for d := 0; d < 40 && !differ; d++ {
		ctx = testing.GetContext()
		ctx.Time = time.Unix(hourUnix(h), 0)
		testing.SetContext(ctx)
		if d > 0 {
			before := town.GetTavern(prev.String())
			town.Settle(cross(cur), prev.String())
			g := town.GetTavern(prev.String())
			day := h / 24
			// 11 hours (13..23) of yesterday, 13 hours (0..12) of today
			m1, a1, c1 := townmath.HarvestCarry(1, townmath.CropGrain, 11, before.Inv[town.GoodGrain], town.FarmStorageCap, farmYieldBps(day-1), before.Carry)
			m2, a2, c2 := townmath.HarvestCarry(1, townmath.CropGrain, 13, a1, town.FarmStorageCap, farmYieldBps(day), c1)
			if g.Inv[town.GoodGrain] != a2 || m1+m2 != a2-before.Inv[town.GoodGrain] || g.LastHour != h || g.Carry != c2 {
				t.Fatalf("day %d: grain %d, want %d (yield %d then %d)", day, g.Inv[town.GoodGrain], a2,
					farmYieldBps(day-1), farmYieldBps(day))
			}
			differ = farmYieldBps(day-1) != farmYieldBps(day)
		}
		f := user("split-farm-" + string(rune('a'+d)))
		testing.SetRealm(testing.NewUserRealm(f))
		town.CreateFarm(cross(cur), "Split Farm")
		prev = f
		h += 24
	}
	if !differ {
		t.Fatalf("setup: no two neighbouring days with different yields in 40 days")
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestFarmHarvestRaisesSupply(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := town.CurrentGameHour()

	f := user("supply-farm")
	testing.SetRealm(testing.NewUserRealm(f))
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)
	town.CreateFarm(cross(cur), "Supply Farm")
	town.SetCrop(cross(cur), townmath.CropHops)
	for _, good := range []int{town.GoodHops, town.GoodGrain} {
		if good == town.GoodGrain {
			town.SetCrop(cross(cur), townmath.CropGrain)
		}
		h += 6
		ctx = testing.GetContext()
		ctx.Time = time.Unix(hourUnix(h), 0)
		testing.SetContext(ctx)
		before := town.GetTavern(f.String())
		supply := town.MarketSupply(good) // drifted to now
		other := town.MarketSupply(town.GoodAle)
		price := town.GoodPriceCg(good)
		town.Settle(cross(cur), f.String())
		g := town.GetTavern(f.String())
		made := g.Inv[good] - before.Inv[good]
		if made <= 0 {
			t.Fatalf("good %d: nothing harvested", good)
		}
		if got := town.MarketSupply(good); got != supply+made {
			t.Fatalf("good %d supply %d, want %d + %d", good, got, supply, made)
		}
		if town.MarketSupply(town.GoodAle) != other {
			t.Fatalf("harvest moved the ale supply")
		}
		base, target := int64(350), int64(1500)
		if good == town.GoodGrain {
			base, target = 200, 3000
		}
		p := town.GoodPriceCg(good)
		if p != townmath.PriceFromSupply(base, townmath.SupplyBps(supply+made, target)) || p > price {
			t.Fatalf("good %d price %d after harvest (was %d)", good, p, price)
		}
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestFarmGetCopyHasNoPubFields(cur realm, t *testing.T) {
	f := user("copy-farm")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Copy Farm")
	g := town.GetTavern(f.String())
	if g.Role != town.RoleFarm || g.Weight != 0 || g.Stock != 0 || g.PriceCg != 0 || g.Seats != 0 ||
		g.HasBarmaid || g.HasNeon || g.Carry != 0 || g.AdLevel != 0 || g.AdEndHour != 0 ||
		g.Crop != townmath.CropGrain {
		t.Fatalf("farm copy has pub fields: %+v", *g)
	}
	// the copy does not alias state
	g.Inv[town.GoodGrain] = 999
	g.Crop = townmath.CropHops
	g.GoldCg = 1
	h := town.GetTavern(f.String())
	if h.Inv[town.GoodGrain] != town.FarmStartGrain || h.Crop != townmath.CropGrain ||
		h.GoldCg != town.GetParams().StartGoldCg {
		t.Fatalf("changing the copy changed state: %+v", *h)
	}
}

// A third party settling a farm every hour of a shortage day gets the same
// crop as one settle at the end of it (the fraction of a unit carries), so
// frequent settles cannot grief a farm's yield.
func TestFarmHourlySettlesEqualOneSettle(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := (town.CurrentGameHour()/24 + 1) * 24 // hour 0 of a fresh day

	k := user("hourly-keeper")
	testing.SetRealm(testing.NewUserRealm(k))
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)
	town.CreateFarm(cross(cur), "Hourly Keeper")
	found := false
	for d := 0; d < 80; d++ {
		ctx = testing.GetContext()
		ctx.Time = time.Unix(hourUnix(h), 0)
		testing.SetContext(ctx)
		town.Settle(cross(cur), k.String())
		if town.EventToday().Kind == townmath.EventShortage {
			found = true
			break
		}
		h += 24
	}
	if !found {
		t.Fatalf("setup: no shortage day within 80 days")
	}
	often := user("hourly-often")
	once := user("hourly-once")
	testing.SetRealm(testing.NewUserRealm(often))
	town.CreateFarm(cross(cur), "Often Farm")
	testing.SetRealm(testing.NewUserRealm(once))
	town.CreateFarm(cross(cur), "Once Farm")
	testing.SetRealm(testing.NewUserRealm(k))
	for i := int64(1); i <= 23; i++ { // every hour of the shortage day
		ctx = testing.GetContext()
		ctx.Time = time.Unix(hourUnix(h+i), 0)
		testing.SetContext(ctx)
		town.Settle(cross(cur), often.String())
	}
	town.Settle(cross(cur), once.String())
	a := town.GetTavern(often.String()).Inv[town.GoodGrain]
	b := town.GetTavern(once.String()).Inv[town.GoodGrain]
	// 23 hours at 1.5 a plot-hour: 34.5 units, 34 stored either way
	_, want, _ := townmath.HarvestCarry(1, townmath.CropGrain, 23, town.FarmStartGrain, town.FarmStorageCap, town.FarmShortageYieldBps, 0)
	// with the carried remainder the two paths are exactly equal
	if a != b || b != want || town.GetTavern(often.String()).Carry != town.GetTavern(once.String()).Carry {
		t.Fatalf("hourly settles %d (carry %d), one settle %d (carry %d), want %d", a,
			town.GetTavern(often.String()).Carry, b, town.GetTavern(once.String()).Carry, want)
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}
