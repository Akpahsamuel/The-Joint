package town_test

import (
	"chain"
	"testing"
	"time"

	"gno.land/p/tavern/townmath"
	town "gno.land/r/tavern/town"
)

// The Town Farm: pubs buy from it at 130% of the market price rising to
// 300% as the town buys more in a day, farms sell grain and hops to it at
// 70%, within daily limits per business (and a town limit on what it buys
// from farms). Limits are all or nothing.

// tfToday is TownFarmToday as one comparable value.
type tfToday struct{ day, sold, bought int64 }

func townFarmToday() tfToday {
	d, s, b := town.TownFarmToday()
	return tfToday{d, s, b}
}

// marketSupplies returns every good's supply.
func marketSupplies() [4]int64 {
	var s [4]int64
	for g := 0; g < 4; g++ {
		s[g] = town.MarketSupply(g)
	}
	return s
}

func TestTownFarmConstants(cur realm, t *testing.T) {
	if town.TownFarmSellBps != 13000 || town.TownFarmBuyBps != 7000 ||
		town.TownFarmSellMaxBps != 30000 || town.TownFarmSellRampUnits != 300 ||
		town.TownFarmDailyBuyGlobal != 600 || town.TownFarmDailyPerPlayer != 60 ||
		town.TownFarmDailyBuyPerPlayer != 120 || town.MaxBuyQty != 100 {
		t.Fatalf("town farm constants changed")
	}
}

func TestSellGoodPaysTownFarmBuyPrice(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := (town.CurrentGameHour()/24+1)*24 + 1

	f := user("sell-pays")
	testing.SetRealm(testing.NewUserRealm(f))
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)
	town.CreateFarm(cross(cur), "Pay Farm")
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+20), 0)
	testing.SetContext(ctx)
	town.Settle(cross(cur), f.String()) // harvest first, so the sale settles nothing
	day := (h + 20) / 24
	if tf := townFarmToday(); tf != (tfToday{day, 0, 0}) {
		t.Fatalf("setup: town farm already traded today: %+v", tf)
	}
	for _, q := range []int64{20, 1} {
		before := town.GetTavern(f.String())
		price := town.GoodPriceCg(town.GoodGrain)
		supply := marketSupplies()
		tf := townFarmToday()
		unit := townmath.TownFarmBuyCg(price, 7000)
		if unit >= price || unit <= 0 {
			t.Fatalf("buy unit %d not below market %d", unit, price)
		}
		town.SellGood(cross(cur), town.GoodGrain, q)
		g := town.GetTavern(f.String())
		if g.GoldCg != before.GoldCg+q*unit || g.Inv[town.GoodGrain] != before.Inv[town.GoodGrain]-q ||
			g.TFDay != day || g.TFSold != before.TFSold+q || g.TFBought != 0 {
			t.Fatalf("sell %d at %d: %+v -> %+v", q, unit, *before, *g)
		}
		// nothing else on the farm moves (farm profit is not tracked yet)
		g.GoldCg, g.Inv, g.TFDay, g.TFSold = before.GoldCg, before.Inv, before.TFDay, before.TFSold
		if !sameAll(before, g) {
			t.Fatalf("sell changed another field: %+v -> %+v", *before, *g)
		}
		if got := townFarmToday(); got != (tfToday{day, tf.sold, tf.bought + q}) {
			t.Fatalf("town farm today %+v after selling %d (was %+v)", got, q, tf)
		}
		want := supply
		want[town.GoodGrain] += q
		if got := marketSupplies(); got != want {
			t.Fatalf("supplies %v, want %v", got, want)
		}
	}

	// hops sell at the hops price
	town.SetCrop(cross(cur), townmath.CropHops)
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+22), 0) // hour 23 of the same day
	testing.SetContext(ctx)
	town.Settle(cross(cur), f.String())
	before := town.GetTavern(f.String())
	if before.Inv[town.GoodHops] < 2 {
		t.Fatalf("setup: hops %d", before.Inv[town.GoodHops])
	}
	unit := townmath.TownFarmBuyCg(town.GoodPriceCg(town.GoodHops), 7000)
	town.SellGood(cross(cur), town.GoodHops, 2)
	g := town.GetTavern(f.String())
	if g.GoldCg != before.GoldCg+2*unit || g.Inv[town.GoodHops] != before.Inv[town.GoodHops]-2 || g.TFSold != 23 {
		t.Fatalf("sell hops: %+v -> %+v", *before, *g)
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestSellGoodLimits(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := (town.CurrentGameHour()/24+1)*24 + 1

	// 11 farms with at least 78 grain each (48 hours of harvest, even on
	// shortage days)
	var farms [11]address
	for i := 0; i < 11; i++ {
		farms[i] = user("sell-limit-" + string(rune('a'+i)))
	}
	for step := int64(0); step <= 2; step++ {
		ctx = testing.GetContext()
		ctx.Time = time.Unix(hourUnix(h+step*24), 0)
		testing.SetContext(ctx)
		for i := 0; i < 11; i++ {
			if step == 0 {
				testing.SetRealm(testing.NewUserRealm(farms[i]))
				town.CreateFarm(cross(cur), "Limit Farm")
			} else {
				town.Settle(cross(cur), farms[i].String())
			}
		}
	}
	day := (h + 48) / 24
	if tf := townFarmToday(); tf != (tfToday{day, 0, 0}) {
		t.Fatalf("setup: town farm already traded today: %+v", tf)
	}
	for i := 0; i < 11; i++ {
		if g := town.GetTavern(farms[i].String()); g.Inv[town.GoodGrain] < 78 {
			t.Fatalf("setup: farm %d has %d grain", i, g.Inv[town.GoodGrain])
		}
	}

	// refused: every field and counter stays as it was
	refused := func(i int, qty int64) {
		g0 := town.GetTavern(farms[i].String())
		tf0, s0, p0 := townFarmToday(), marketSupplies(), town.GoodPriceCg(town.GoodGrain)
		abortsContains(t, "town: town farm limit reached", func() { town.SellGood(cross(cur), town.GoodGrain, qty) })
		if !sameAll(g0, town.GetTavern(farms[i].String())) || townFarmToday() != tf0 ||
			marketSupplies() != s0 || town.GoodPriceCg(town.GoodGrain) != p0 {
			t.Fatalf("refused sale of %d by farm %d changed state", qty, i)
		}
	}

	// per player: 60 a day
	testing.SetRealm(testing.NewUserRealm(farms[0]))
	abortsContains(t, "town: town farm limit reached", func() { town.SellGood(cross(cur), town.GoodGrain, 61) })
	town.SellGood(cross(cur), town.GoodGrain, 60)
	if g := town.GetTavern(farms[0].String()); g.TFSold != 60 || g.TFDay != day {
		t.Fatalf("farm 0 after 60: %+v", *g)
	}
	refused(0, 1)

	// global: 600 a day, all or nothing
	for i := 1; i <= 8; i++ {
		testing.SetRealm(testing.NewUserRealm(farms[i]))
		town.SellGood(cross(cur), town.GoodGrain, 60)
	}
	testing.SetRealm(testing.NewUserRealm(farms[9]))
	town.SellGood(cross(cur), town.GoodGrain, 30)
	if tf := townFarmToday(); tf != (tfToday{day, 0, 570}) {
		t.Fatalf("town farm today %+v, want 570 bought", tf)
	}
	testing.SetRealm(testing.NewUserRealm(farms[10]))
	refused(10, 31) // 30 would fit: nothing is sold
	town.SellGood(cross(cur), town.GoodGrain, 30)
	refused(10, 1)
	testing.SetRealm(testing.NewUserRealm(farms[9]))
	refused(9, 1) // 30 of its own 60 left, but the town is full
	if tf := townFarmToday(); tf != (tfToday{day, 0, 600}) {
		t.Fatalf("town farm today %+v, want 600 bought", tf)
	}

	// the next day resets both counters
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+72), 0)
	testing.SetContext(ctx)
	if tf := townFarmToday(); tf != (tfToday{day + 1, 0, 0}) {
		t.Fatalf("next day town farm today %+v", tf)
	}
	testing.SetRealm(testing.NewUserRealm(farms[0]))
	town.SellGood(cross(cur), town.GoodGrain, 60)
	if g := town.GetTavern(farms[0].String()); g.TFSold != 60 || g.TFDay != day+1 {
		t.Fatalf("farm 0 next day: %+v", *g)
	}
	if tf := townFarmToday(); tf != (tfToday{day + 1, 0, 60}) {
		t.Fatalf("next day after a sale: %+v", tf)
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestSellGoodValidation(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := (town.CurrentGameHour()/24+1)*24 + 1
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)

	p := user("sell-val-pub")
	testing.SetRealm(testing.NewUserRealm(p))
	town.CreateTavern(cross(cur), "Seller Inn")
	pb := town.GetTavern(p.String())
	abortsContains(t, "town: farms only", func() { town.SellGood(cross(cur), town.GoodGrain, 1) })
	if !sameAll(pb, town.GetTavern(p.String())) {
		t.Fatalf("pub changed after SellGood")
	}

	f := user("sell-val-farm")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Val Farm")
	fb := town.GetTavern(f.String())
	tf0, s0 := townFarmToday(), marketSupplies()
	for _, q := range []int64{0, -1, 101, -1 << 62, 1 << 62} {
		abortsContains(t, "quantity must be", func() { town.SellGood(cross(cur), town.GoodGrain, q) })
	}
	for _, g := range []int{town.GoodAle, town.GoodMead} {
		abortsContains(t, "only grain and hops", func() { town.SellGood(cross(cur), g, 1) })
	}
	for _, g := range []int{-1, 4, 1 << 30} {
		abortsContains(t, "unknown good", func() { town.SellGood(cross(cur), g, 1) })
	}
	abortsContains(t, "not enough", func() { town.SellGood(cross(cur), town.GoodGrain, town.FarmStartGrain+1) })
	abortsContains(t, "not enough", func() { town.SellGood(cross(cur), town.GoodHops, 1) })
	testing.SetOriginSend(chain.NewCoins(chain.NewCoin("ugnot", 1000)))
	abortsContains(t, "no coins", func() { town.SellGood(cross(cur), town.GoodGrain, 1) })
	testing.SetOriginSend(chain.NewCoins())
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), true)
	testing.SetRealm(testing.NewUserRealm(f))
	abortsContains(t, "paused", func() { town.SellGood(cross(cur), town.GoodGrain, 1) })
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), false)
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/other"))
	abortsContains(t, "user call", func() { town.SellGood(cross(cur), town.GoodGrain, 1) })
	testing.SetRealm(testing.NewUserRealm(user("sell-val-nobody")))
	abortsContains(t, "no tavern", func() { town.SellGood(cross(cur), town.GoodGrain, 1) })
	if !sameAll(fb, town.GetTavern(f.String())) || townFarmToday() != tf0 || marketSupplies() != s0 {
		t.Fatalf("state changed after refused sales")
	}

	// all its stock is fine, and hops are fine once grown
	testing.SetRealm(testing.NewUserRealm(f))
	town.SellGood(cross(cur), town.GoodGrain, town.FarmStartGrain)
	town.SetCrop(cross(cur), townmath.CropHops)
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+2), 0)
	testing.SetContext(ctx)
	town.SellGood(cross(cur), town.GoodHops, 1) // settles first: hours h+1, h+2 grew hops
	g := town.GetTavern(f.String())
	if g.Inv[town.GoodGrain] != 0 || g.Inv[town.GoodHops] <= 0 || g.TFSold != town.FarmStartGrain+1 {
		t.Fatalf("after valid sales: %+v", *g)
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestBuyGoodPaysTownFarmSellPrice(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := (town.CurrentGameHour()/24+1)*24 + 3 // night: no sales

	// a keeper farm steps the days; first a quiet day, then a shortage day
	k := user("tf-buy-keeper")
	testing.SetRealm(testing.NewUserRealm(k))
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)
	town.CreateFarm(cross(cur), "Keeper Farm")
	for _, shortage := range []bool{false, true} {
		found := false
		for d := 0; d < 80; d++ {
			h += 24
			ctx = testing.GetContext()
			ctx.Time = time.Unix(hourUnix(h), 0)
			testing.SetContext(ctx)
			town.Settle(cross(cur), k.String())
			if (town.EventToday().Kind == townmath.EventShortage) == shortage {
				found = true
				break
			}
		}
		if !found {
			t.Fatalf("setup: no day with shortage=%v within 80 days", shortage)
		}
		day := h / 24
		if tf := townFarmToday(); tf != (tfToday{day, 0, 0}) {
			t.Fatalf("setup: town farm already traded today: %+v", tf)
		}
		ramp := int64(300)
		if shortage {
			ramp = 150
		}
		// pubs buy 20 grain each (at most 3 x 342 cg a unit, so it fits the
		// start gold) until the town bought past the ramp: the price climbs
		// to 300% of the market and nobody is refused
		sold := int64(0)
		for n := 0; sold < ramp+40; n++ {
			p := user("tf-buy-" + string(rune('a'+n)) + ufmtBool(shortage))
			testing.SetRealm(testing.NewUserRealm(p))
			town.CreateTavern(cross(cur), "Buyer Inn")
			before := town.GetTavern(p.String())
			price := town.GoodPriceCg(town.GoodGrain)
			s := sold
			if s > ramp {
				s = ramp
			}
			bps := 13000 + 17000*s/ramp
			if got := town.TownFarmSellBpsToday(); got != bps {
				t.Fatalf("sell bps %d after %d sold, want %d", got, sold, bps)
			}
			unit := townmath.TownFarmSellCg(price, bps)
			s0 := marketSupplies()
			_, d0 := town.GoldFlow()
			town.BuyGood(cross(cur), town.GoodGrain, 20)
			g := town.GetTavern(p.String())
			if unit <= price || g.GoldCg != before.GoldCg-20*unit || g.ProfitTodayCg != before.ProfitTodayCg-20*unit ||
				g.SeasonProfitCg != before.SeasonProfitCg-20*unit || g.Inv[town.GoodGrain] != 20 ||
				g.TFDay != day || g.TFBought != 20 || g.TFSold != 0 {
				t.Fatalf("buy 20 at %d (market %d): %+v -> %+v", unit, price, *before, *g)
			}
			if _, d1 := town.GoldFlow(); d1 != d0+20*unit {
				t.Fatalf("destroyed %d -> %d, want +%d", d0, d1, 20*unit)
			}
			want := s0
			want[town.GoodGrain] -= 20
			if marketSupplies() != want {
				t.Fatalf("supplies %v, want %v", marketSupplies(), want)
			}
			sold += 20
			if tf := townFarmToday(); tf != (tfToday{day, sold, 0}) {
				t.Fatalf("town farm today %+v, want %d sold", tf, sold)
			}
		}
		if town.TownFarmSellBpsToday() != 30000 {
			t.Fatalf("past the ramp: bps %d, want 30000", town.TownFarmSellBpsToday())
		}
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func ufmtBool(b bool) string {
	if b {
		return "-s"
	}
	return "-q"
}

// The Town Farm charges more than it pays at any market price of 2 or more,
// so buying from it and selling back always loses gold.
func TestTownFarmSpreadPositive(cur realm, t *testing.T) {
	for p := int64(2); p <= 5000; p++ {
		sell := townmath.TownFarmSellCg(p, town.TownFarmSellBps)
		buy := townmath.TownFarmBuyCg(p, town.TownFarmBuyBps)
		if sell <= buy || buy > p || sell < p {
			t.Fatalf("market %d: town farm sells at %d, buys at %d", p, sell, buy)
		}
	}
	for _, g := range []int{town.GoodGrain, town.GoodHops} {
		p := town.GoodPriceCg(g)
		if p < 2 {
			t.Fatalf("good %d price %d below 2", g, p)
		}
		if townmath.TownFarmSellCg(p, 13000) <= townmath.TownFarmBuyCg(p, 7000) {
			t.Fatalf("good %d: no spread at %d", g, p)
		}
	}
}

// A shortage no longer multiplies the grain price: the price is the supply
// formula on a shortage day and on a quiet day alike.
func TestShortageNoLongerRaisesPrice(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := (town.CurrentGameHour()/24+1)*24 + 3

	k := user("short-price-keeper")
	testing.SetRealm(testing.NewUserRealm(k))
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)
	town.CreateFarm(cross(cur), "Price Farm")
	for _, shortage := range []bool{true, false} {
		found := false
		for d := 0; d < 80; d++ {
			h += 24
			ctx = testing.GetContext()
			ctx.Time = time.Unix(hourUnix(h), 0)
			testing.SetContext(ctx)
			town.Settle(cross(cur), k.String())
			if (town.EventToday().Kind == townmath.EventShortage) == shortage {
				found = true
				break
			}
		}
		if !found {
			t.Fatalf("setup: no day with shortage=%v within 80 days", shortage)
		}
		if shortage && town.EventToday().GrainMulBps == 10000 {
			t.Fatalf("setup: the shortage event no longer carries a grain multiplier")
		}
		want := townmath.PriceFromSupply(200, townmath.SupplyBps(town.MarketSupply(town.GoodGrain), 3000))
		if got := town.GoodPriceCg(town.GoodGrain); got != want {
			t.Fatalf("shortage=%v: grain price %d, want the supply price %d", shortage, got, want)
		}
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestTownFarmTodayResetsOnNewDay(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := (town.CurrentGameHour()/24+1)*24 + 2
	day := h / 24

	p := user("tf-reset-pub")
	f := user("tf-reset-farm")
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)
	if tf := townFarmToday(); tf != (tfToday{day, 0, 0}) {
		t.Fatalf("setup: town farm already traded today: %+v", tf)
	}
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Reset Farm")
	town.SellGood(cross(cur), town.GoodGrain, 4)
	testing.SetRealm(testing.NewUserRealm(p))
	town.CreateTavern(cross(cur), "Reset Inn")
	town.BuyGood(cross(cur), town.GoodGrain, 5)
	if tf := townFarmToday(); tf != (tfToday{day, 5, 4}) {
		t.Fatalf("day %d: %+v", day, tf)
	}

	// the next day reads as empty before anyone trades
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+24), 0)
	testing.SetContext(ctx)
	if tf := townFarmToday(); tf != (tfToday{day + 1, 0, 0}) {
		t.Fatalf("day %d before trades: %+v", day+1, tf)
	}
	if g := town.GetTavern(p.String()); g.TFDay != day || g.TFBought != 5 {
		t.Fatalf("a read changed the pub: %+v", *g)
	}
	town.BuyGood(cross(cur), town.GoodGrain, 3)
	if g := town.GetTavern(p.String()); g.TFDay != day+1 || g.TFBought != 3 || g.TFSold != 0 {
		t.Fatalf("pub counters after the roll: %+v", *g)
	}
	testing.SetRealm(testing.NewUserRealm(f))
	town.SellGood(cross(cur), town.GoodGrain, 2)
	if g := town.GetTavern(f.String()); g.TFDay != day+1 || g.TFSold != 2 || g.TFBought != 0 {
		t.Fatalf("farm counters after the roll: %+v", *g)
	}
	if tf := townFarmToday(); tf != (tfToday{day + 1, 3, 2}) {
		t.Fatalf("day %d: %+v", day+1, tf)
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// Farm-only actions refuse pubs, and pub-only actions refuse farms.
func TestTownFarmRoles(cur realm, t *testing.T) {
	p := user("tf-roles-pub")
	testing.SetRealm(testing.NewUserRealm(p))
	town.CreateTavern(cross(cur), "Roles Inn")
	pb := town.GetTavern(p.String())
	abortsContains(t, "town: farms only", func() { town.SellGood(cross(cur), town.GoodGrain, 1) })
	abortsContains(t, "town: farms only", func() { town.SetCrop(cross(cur), townmath.CropHops) })
	if !sameAll(pb, town.GetTavern(p.String())) {
		t.Fatalf("pub changed")
	}
	f := user("tf-roles-farm")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Roles Farm")
	fb := town.GetTavern(f.String())
	abortsContains(t, "town: pubs only", func() { town.BuyGood(cross(cur), town.GoodGrain, 1) })
	if !sameAll(fb, town.GetTavern(f.String())) {
		t.Fatalf("farm changed")
	}
}

// The sell price ramps from 130% to 300% of the market over
// TownFarmSellRampUnits units a day (half of them on a shortage day).
func TestSellRampRaisesPrice(cur realm, t *testing.T) {
	for _, shortage := range []bool{false, true} {
		ramp := int64(300)
		if shortage {
			ramp = 150
		}
		prev := int64(0)
		for sold := int64(-5); sold <= 2*ramp; sold++ {
			got := town.TownFarmSellBpsAt(sold, shortage)
			s := sold
			if s < 0 {
				s = 0
			}
			if s > ramp {
				s = ramp
			}
			if want := 13000 + 17000*s/ramp; got != want {
				t.Fatalf("shortage %v sold %d: bps %d, want %d", shortage, sold, got, want)
			}
			if got < prev || got < 13000 || got > 30000 {
				t.Fatalf("shortage %v sold %d: bps %d (prev %d)", shortage, sold, got, prev)
			}
			prev = got
		}
		if town.TownFarmSellBpsAt(0, shortage) != 13000 || town.TownFarmSellBpsAt(ramp, shortage) != 30000 ||
			town.TownFarmSellBpsAt(1<<62, shortage) != 30000 {
			t.Fatalf("shortage %v: ramp ends wrong", shortage)
		}
	}
	if town.TownFarmSellBpsAt(75, true) != 21500 || town.TownFarmSellBpsAt(150, false) != 21500 ||
		town.TownFarmSellBpsAt(150, true) != 30000 {
		t.Fatalf("a shortage day must ramp twice as fast")
	}
	// at 300% the unit price is exactly 3 x market (townmath clamps at 30000)
	for _, p := range []int64{131, 200, 263, 460} {
		if townmath.TownFarmSellCg(p, town.TownFarmSellBpsAt(1000, false)) != 3*p {
			t.Fatalf("market %d at the top of the ramp", p)
		}
	}
	// the realm's live value follows the formula
	_, sold, _ := town.TownFarmToday()
	if town.TownFarmSellBpsToday() != town.TownFarmSellBpsAt(sold, town.EventToday().Kind == townmath.EventShortage) {
		t.Fatalf("TownFarmSellBpsToday differs from the formula")
	}
}

// Throwaway pubs buying all they can only make grain dearer: an honest pub
// is never refused by a town-wide limit.
func TestDustPubsCannotDenyGrain(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := (town.CurrentGameHour()/24+1)*24 + 3
	day := h / 24
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)
	if tf := townFarmToday(); tf != (tfToday{day, 0, 0}) {
		t.Fatalf("setup: town farm already traded today: %+v", tf)
	}

	paid, base, qty := int64(0), int64(0), int64(0)
	for i := 0; i < 5; i++ {
		a := user("dust-pub-" + string(rune('a'+i)))
		testing.SetRealm(testing.NewUserRealm(a))
		town.CreateTavern(cross(cur), "Dust Inn")
		// orders of 20 up to the 120 a day, while the gold lasts
		for j := 0; j < 6; j++ {
			market := town.GoodPriceCg(town.GoodGrain)
			cost := 20 * townmath.TownFarmSellCg(market, town.TownFarmSellBpsToday())
			g := town.GetTavern(a.String())
			if cost > g.GoldCg {
				abortsContains(t, "not enough gold", func() { town.BuyGood(cross(cur), town.GoodGrain, 20) })
				break
			}
			_, d0 := town.GoldFlow()
			town.BuyGood(cross(cur), town.GoodGrain, 20)
			if _, d1 := town.GoldFlow(); d1-d0 != cost || town.GetTavern(a.String()).GoldCg != g.GoldCg-cost {
				t.Fatalf("attacker %d paid %d, destroyed +%d", i, cost, d1-d0)
			}
			paid += cost
			base += 20 * townmath.TownFarmSellCg(market, 13000)
			qty += 20
		}
	}
	if _, sold, _ := town.TownFarmToday(); sold != qty || qty < 100 {
		t.Fatalf("setup: attackers bought %d (town says %d)", qty, sold)
	}
	if paid <= base {
		t.Fatalf("attackers paid %d, no more than the base price %d", paid, base)
	}
	// an honest pub still buys, at the ramped price
	o := user("dust-honest")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Honest Inn")
	market := town.GoodPriceCg(town.GoodGrain)
	unit := townmath.TownFarmSellCg(market, town.TownFarmSellBpsToday())
	if unit <= townmath.TownFarmSellCg(market, 13000) {
		t.Fatalf("setup: the ramp did not move (%d)", unit)
	}
	_, d0 := town.GoldFlow()
	town.BuyGood(cross(cur), town.GoodGrain, 12)
	g := town.GetTavern(o.String())
	if _, d1 := town.GoldFlow(); g.Inv[town.GoodGrain] != 12 || g.GoldCg != town.GetParams().StartGoldCg-12*unit || d1-d0 != 12*unit {
		t.Fatalf("honest pub: %+v (unit %d)", *g, unit)
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// A pub buys at most 120 units a day from the Town Farm, grain and hops
// together, all or nothing; the limit is checked before the gold.
func TestBuyGoodPerPlayerCap120(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := (town.CurrentGameHour()/24+1)*24 + 3
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)
	if tf := townFarmToday(); tf != (tfToday{h / 24, 0, 0}) {
		t.Fatalf("setup: town farm already traded today: %+v", tf)
	}

	o := user("cap120-pub")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Cap Inn")
	town.BuyGood(cross(cur), town.GoodGrain, 60)
	refuse := func(good int, qty int64, msg string) {
		g0, tf0, s0 := town.GetTavern(o.String()), townFarmToday(), marketSupplies()
		abortsContains(t, msg, func() { town.BuyGood(cross(cur), good, qty) })
		if !sameAll(g0, town.GetTavern(o.String())) || townFarmToday() != tf0 || marketSupplies() != s0 {
			t.Fatalf("refused buy of %d changed state", qty)
		}
	}
	// 60 + 61 > 120 (grain and hops count together): refused by the limit,
	// although the pub could not pay for it either
	refuse(town.GoodHops, 61, "town farm limit reached")
	refuse(town.GoodGrain, 61, "town farm limit reached")
	// 60 more fits the limit: only the gold can refuse it
	g := town.GetTavern(o.String())
	cost := 60 * townmath.TownFarmSellCg(town.GoodPriceCg(town.GoodHops), town.TownFarmSellBpsToday())
	if cost > g.GoldCg {
		refuse(town.GoodHops, 60, "not enough gold")
		// a smaller order up to exactly 120 is still fine
		town.BuyGood(cross(cur), town.GoodGrain, 10)
		refuse(town.GoodGrain, 51, "town farm limit reached")
	} else {
		town.BuyGood(cross(cur), town.GoodHops, 60)
		refuse(town.GoodGrain, 1, "town farm limit reached")
	}
	if g := town.GetTavern(o.String()); g.TFBought != g.Inv[town.GoodGrain]+g.Inv[town.GoodHops] || g.TFBought > 120 {
		t.Fatalf("pub counters %+v", *g)
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// The ramp starts again at 130% each game day.
func TestRampResetsOnNewDay(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := (town.CurrentGameHour()/24+1)*24 + 3
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)
	if tf := townFarmToday(); tf != (tfToday{h / 24, 0, 0}) {
		t.Fatalf("setup: town farm already traded today: %+v", tf)
	}

	o := user("ramp-reset-pub")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Ramp Inn")
	town.BuyGood(cross(cur), town.GoodGrain, 40)
	shortage := town.EventToday().Kind == townmath.EventShortage
	if got := town.TownFarmSellBpsToday(); got != town.TownFarmSellBpsAt(40, shortage) || got <= 13000 {
		t.Fatalf("after 40 sold: bps %d", got)
	}
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+24), 0)
	testing.SetContext(ctx)
	if got := town.TownFarmSellBpsToday(); got != 13000 {
		t.Fatalf("next day before trades: bps %d, want 13000", got)
	}
	town.Settle(cross(cur), o.String()) // the day's sales first, so the buy settles nothing
	g0 := town.GetTavern(o.String())
	market := town.GoodPriceCg(town.GoodGrain)
	town.BuyGood(cross(cur), town.GoodGrain, 5)
	g := town.GetTavern(o.String())
	if want := g0.GoldCg - 5*townmath.TownFarmSellCg(market, 13000); g.GoldCg != want || g.TFBought != 5 {
		t.Fatalf("next day buy at 130%%: gold %d, want %d (%+v)", g.GoldCg, want, *g)
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}
