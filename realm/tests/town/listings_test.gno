package town_test

import (
	"chain"
	"testing"

	"gno.land/p/tavern/townmath"
	town "gno.land/r/tavern/town"
)

// Player listings: farms list grain and hops at their own price (the goods
// go into escrow), pubs buy any part, the seller gets the price minus a 5%
// fee that is destroyed, and a listing that sells out or is cancelled is
// removed.

// newestListing returns the open listing with the highest ID (the one the
// last ListGoods made).
func newestListing(t *testing.T) town.Listing {
	t.Helper()
	n := town.ListingCount()
	if n < 1 {
		t.Fatalf("no listings")
	}
	ls := town.Listings(n-1, 1)
	if len(ls) != 1 {
		t.Fatalf("Listings(%d, 1) returned %d", n-1, len(ls))
	}
	return ls[0]
}

// sameListing reports whether listing id is open with exactly the fields of l.
func sameListing(id uint64, l town.Listing) bool {
	g, ok := town.GetListing(id)
	return ok && g.ID == l.ID && g.Seller == l.Seller && g.Good == l.Good && g.Qty == l.Qty && g.PriceCg == l.PriceCg
}

func min64(a, b int64) int64 {
	if a < b {
		return a
	}
	return b
}

func TestListingConstants(cur realm, t *testing.T) {
	if town.MinListingPriceCg != 50 || town.MaxListingPriceCg != 2000 || town.MaxListingQty != 200 ||
		town.MaxOpenListings != 5 || town.ListingFeeBps != 500 {
		t.Fatalf("listing constants changed")
	}
}

func TestListGoodsEscrow(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := town.CurrentGameHour() + 1
	setHour(h)

	f := user("ts-escrow-farm")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Escrow Farm")
	setHour(h + 20)
	town.Settle(cross(cur), f.String())
	before := town.GetTavern(f.String())
	if before.Inv[town.GoodGrain] < 20 {
		t.Fatalf("setup: grain %d", before.Inv[town.GoodGrain])
	}
	n0 := town.ListingCount()
	c0, d0 := town.GoldFlow()
	town.ListGoods(cross(cur), town.GoodGrain, 10, 120)
	l := newestListing(t)
	if l.Seller != f || l.Good != town.GoodGrain || l.Qty != 10 || l.PriceCg != 120 || l.ID == 0 {
		t.Fatalf("listing %+v", l)
	}
	if g, ok := town.GetListing(l.ID); !ok || g != l {
		t.Fatalf("GetListing(%d) = %+v, %v", l.ID, g, ok)
	}
	after := town.GetTavern(f.String())
	if after.Inv[town.GoodGrain] != before.Inv[town.GoodGrain]-10 || after.OpenListings != 1 ||
		town.OpenListings(f.String()) != 1 || town.ListingCount() != n0+1 {
		t.Fatalf("escrow: %+v -> %+v", *before, *after)
	}
	after.Inv, after.OpenListings = before.Inv, before.OpenListings
	if !sameFull(before, after) {
		t.Fatalf("listing changed another field: %+v -> %+v", *before, *after)
	}
	if c, d := town.GoldFlow(); c != c0 || d != d0 {
		t.Fatalf("listing moved the gold flow")
	}

	// the farm is settled first: the harvest since its last settle can be listed
	setHour(h + 30)
	stored := town.GetTavern(f.String())
	q := stored.Inv[town.GoodGrain] + 5
	town.ListGoods(cross(cur), town.GoodGrain, q, 2000)
	made, want, _ := expectHarvest(stored.Plots, stored.Crop, stored.Inv[town.GoodGrain], stored.Carry, stored.LastHour, h+30)
	g := town.GetTavern(f.String())
	if made < 5 || g.Inv[town.GoodGrain] != want-q || g.LastHour != h+30 || g.OpenListings != 2 {
		t.Fatalf("list after harvest: made %d, grain %d (want %d)", made, g.Inv[town.GoodGrain], want-q)
	}
	if l2 := newestListing(t); l2.ID <= l.ID || l2.Qty != q || l2.PriceCg != 2000 {
		t.Fatalf("second listing %+v", l2)
	}

	// hops list the same way
	town.SetCrop(cross(cur), townmath.CropHops)
	setHour(h + 40)
	town.Settle(cross(cur), f.String())
	hb := town.GetTavern(f.String()).Inv[town.GoodHops]
	if hb < 3 {
		t.Fatalf("setup: hops %d", hb)
	}
	town.ListGoods(cross(cur), town.GoodHops, 3, 50)
	if l3 := newestListing(t); l3.Good != town.GoodHops || l3.Qty != 3 || town.GetTavern(f.String()).Inv[town.GoodHops] != hb-3 {
		t.Fatalf("hops listing %+v", l3)
	}
	checkGold(t, "escrow")

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestListGoodsValidation(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := town.CurrentGameHour() + 1
	setHour(h)

	f := user("ts-valid-farm")
	p := user("ts-valid-pub")
	testing.SetRealm(testing.NewUserRealm(p))
	town.CreateTavern(cross(cur), "Valid Pub")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Valid Farm")
	setHour(h + 24)
	town.Settle(cross(cur), f.String()) // every refusal below is in this hour
	for i := 0; i < 4; i++ {
		town.ListGoods(cross(cur), town.GoodGrain, 1, 100)
	}
	bf, bp, n0 := town.GetTavern(f.String()), town.GetTavern(p.String()), town.ListingCount()
	same := func(step string) {
		if !sameFull(bf, town.GetTavern(f.String())) || !sameFull(bp, town.GetTavern(p.String())) ||
			town.ListingCount() != n0 {
			t.Fatalf("%s changed state", step)
		}
	}

	testing.SetRealm(testing.NewUserRealm(p))
	abortsContains(t, "town: farms only", func() { town.ListGoods(cross(cur), town.GoodGrain, 1, 100) })
	same("pub")
	testing.SetRealm(testing.NewUserRealm(f))
	abortsContains(t, "grain and hops only", func() { town.ListGoods(cross(cur), town.GoodMead, 1, 100) })
	abortsContains(t, "grain and hops only", func() { town.ListGoods(cross(cur), town.GoodAle, 1, 100) })
	abortsContains(t, "unknown good", func() { town.ListGoods(cross(cur), 9, 1, 100) })
	same("goods")
	for _, q := range []int64{0, -1, 201} {
		abortsContains(t, "listing quantity must be 1 to 200", func() { town.ListGoods(cross(cur), town.GoodGrain, q, 100) })
	}
	same("quantities")
	for _, pr := range []int64{49, 2001, 0, -50} {
		abortsContains(t, "listing price must be 50 to 2000", func() { town.ListGoods(cross(cur), town.GoodGrain, 1, pr) })
	}
	same("prices")
	stock := bf.Inv[town.GoodGrain]
	if stock >= 200 || stock < 2 {
		t.Fatalf("setup: grain %d", stock)
	}
	abortsContains(t, "not enough stock", func() { town.ListGoods(cross(cur), town.GoodGrain, stock+1, 100) })
	abortsContains(t, "not enough stock", func() { town.ListGoods(cross(cur), town.GoodHops, 1, 100) })
	same("stock")
	testing.SetOriginSend(chain.NewCoins(chain.NewCoin("ugnot", 1)))
	abortsContains(t, "no coins", func() { town.ListGoods(cross(cur), town.GoodGrain, 1, 100) })
	testing.SetOriginSend(chain.NewCoins())
	same("coins")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), true)
	testing.SetRealm(testing.NewUserRealm(f))
	abortsContains(t, "paused", func() { town.ListGoods(cross(cur), town.GoodGrain, 1, 100) })
	// reads still work while paused
	if l := newestListing(t); l.Seller != f || town.OpenListings(f.String()) != 4 || len(town.Listings(0, 50)) == 0 {
		t.Fatalf("listing reads failed while paused")
	} else if g, ok := town.GetListing(l.ID); !ok || g != l {
		t.Fatalf("GetListing failed while paused")
	}
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), false)
	same("paused")
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/other"))
	abortsContains(t, "user call", func() { town.ListGoods(cross(cur), town.GoodGrain, 1, 100) })
	same("realm caller")

	// the 5th listing is fine, the 6th is refused
	testing.SetRealm(testing.NewUserRealm(f))
	town.ListGoods(cross(cur), town.GoodGrain, 1, 100)
	bf, n0 = town.GetTavern(f.String()), town.ListingCount()
	if bf.OpenListings != 5 {
		t.Fatalf("setup: %d open listings", bf.OpenListings)
	}
	abortsContains(t, "at most 5 open listings", func() { town.ListGoods(cross(cur), town.GoodGrain, 1, 100) })
	same("6th listing")

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestBuyListingTransfer(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour()+1, 3)
	setHour(h)

	f := user("ts-buy-farm")
	f2 := user("ts-buy-farm2")
	p := user("ts-buy-pub")
	testing.SetRealm(testing.NewUserRealm(p))
	town.CreateTavern(cross(cur), "Buy Pub")
	testing.SetRealm(testing.NewUserRealm(f2))
	town.CreateFarm(cross(cur), "Buy Farm Two")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Buy Farm")
	setHour(h + 24)
	town.Settle(cross(cur), f.String())
	// Bank a day on the second farm too. A single later catch-up can land
	// on a shortage day (the event chain depends on earlier tests) and then
	// it has too little grain to list past the Town Farm's daily cap.
	testing.SetRealm(testing.NewUserRealm(f2))
	town.Settle(cross(cur), f2.String())
	testing.SetRealm(testing.NewUserRealm(f))
	town.ListGoods(cross(cur), town.GoodGrain, 30, 137)
	l := newestListing(t)
	testing.SetRealm(testing.NewUserRealm(p))
	town.Settle(cross(cur), p.String()) // the buys then settle nothing

	// partial fill: 20 of 30
	bb, bs := town.GetTavern(p.String()), town.GetTavern(f.String())
	c0, d0 := town.GoldFlow()
	town.BuyListing(cross(cur), l.ID, 20)
	total := int64(20 * 137)
	fee := townmath.MulBps(total, town.ListingFeeBps)
	if fee != 137 {
		t.Fatalf("fee %d", fee)
	}
	ab, as := town.GetTavern(p.String()), town.GetTavern(f.String())
	if ab.GoldCg != bb.GoldCg-total || as.GoldCg != bs.GoldCg+total-fee ||
		ab.Inv[town.GoodGrain] != bb.Inv[town.GoodGrain]+20 || ab.ProfitTodayCg != bb.ProfitTodayCg-total ||
		ab.SeasonProfitCg != bb.SeasonProfitCg-total || ab.TFBought != bb.TFBought || as.OpenListings != 1 {
		t.Fatalf("partial fill: buyer %+v -> %+v, seller gold %d -> %d", *bb, *ab, bs.GoldCg, as.GoldCg)
	}
	if c, d := town.GoldFlow(); c != c0 || d != d0+fee {
		t.Fatalf("flow: created %d -> %d, destroyed %d -> %d (fee %d)", c0, c, d0, d, fee)
	}
	l.Qty = 10
	if !sameListing(l.ID, l) {
		t.Fatalf("listing after partial fill: %+v", l)
	}
	checkGold(t, "partial fill")

	// full fill: the last 10, then the listing is gone
	n0 := town.ListingCount()
	bb, bs = ab, as
	town.BuyListing(cross(cur), l.ID, 10)
	ab, as = town.GetTavern(p.String()), town.GetTavern(f.String())
	total = 10 * 137
	fee = townmath.MulBps(total, town.ListingFeeBps)
	if ab.GoldCg != bb.GoldCg-total || as.GoldCg != bs.GoldCg+total-fee || ab.Inv[town.GoodGrain] != bb.Inv[town.GoodGrain]+10 {
		t.Fatalf("full fill: buyer gold %d -> %d, seller %d -> %d", bb.GoldCg, ab.GoldCg, bs.GoldCg, as.GoldCg)
	}
	if _, ok := town.GetListing(l.ID); ok || town.ListingCount() != n0-1 || as.OpenListings != 0 || town.OpenListings(f.String()) != 0 {
		t.Fatalf("sold-out listing not removed")
	}
	abortsContains(t, "no such listing", func() { town.BuyListing(cross(cur), l.ID, 1) })
	checkGold(t, "full fill")

	// the Town Farm's limits and ramp do not apply: more than its 120 a
	// day, at the seller's price
	setHour(h + 48)
	testing.SetRealm(testing.NewUserRealm(f))
	town.Settle(cross(cur), f.String())
	q1 := min64(town.GetTavern(f.String()).Inv[town.GoodGrain], 70)
	town.ListGoods(cross(cur), town.GoodGrain, q1, 50)
	la := newestListing(t)
	testing.SetRealm(testing.NewUserRealm(f2))
	town.Settle(cross(cur), f2.String())
	q2 := min64(town.GetTavern(f2.String()).Inv[town.GoodGrain], 70)
	town.ListGoods(cross(cur), town.GoodGrain, q2, 50)
	lb := newestListing(t)
	if q1+q2 <= town.TownFarmDailyBuyPerPlayer {
		t.Fatalf("setup: only %d + %d grain listed", q1, q2)
	}
	testing.SetRealm(testing.NewUserRealm(p))
	town.Settle(cross(cur), p.String())
	bb = town.GetTavern(p.String())
	ramp := town.TownFarmSellBpsFor(p.String())
	town.BuyListing(cross(cur), la.ID, q1)
	town.BuyListing(cross(cur), lb.ID, q2)
	ab = town.GetTavern(p.String())
	if ab.GoldCg != bb.GoldCg-(q1+q2)*50 || ab.Inv[town.GoodGrain] != bb.Inv[town.GoodGrain]+q1+q2 ||
		ab.TFBought != bb.TFBought || ab.TFDay != bb.TFDay || town.TownFarmSellBpsFor(p.String()) != ramp {
		t.Fatalf("listing buys past the town farm limit: %+v -> %+v", *bb, *ab)
	}
	checkGold(t, "big buy")

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestBuyListingGuards(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour()+1, 3)
	setHour(h)

	f := user("ts-guard-farm")
	p := user("ts-guard-pub")
	testing.SetRealm(testing.NewUserRealm(p))
	town.CreateTavern(cross(cur), "Guard Pub")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Guard Seller")
	setHour(h + 24)
	town.Settle(cross(cur), f.String())
	town.ListGoods(cross(cur), town.GoodGrain, 20, 2000)
	l := newestListing(t)
	testing.SetRealm(testing.NewUserRealm(p))
	town.Settle(cross(cur), p.String()) // every refusal below is in this hour
	bp, bf := town.GetTavern(p.String()), town.GetTavern(f.String())
	c0, d0 := town.GoldFlow()
	same := func(step string) {
		c, d := town.GoldFlow()
		if !sameFull(bp, town.GetTavern(p.String())) || !sameFull(bf, town.GetTavern(f.String())) ||
			!sameListing(l.ID, l) || c != c0 || d != d0 {
			t.Fatalf("%s changed state", step)
		}
	}

	testing.SetRealm(testing.NewUserRealm(f))
	abortsContains(t, "town: pubs only", func() { town.BuyListing(cross(cur), l.ID, 1) })
	same("farm buyer")
	testing.SetRealm(testing.NewUserRealm(p))
	for _, q := range []int64{0, -1, 21} {
		abortsContains(t, "quantity must be 1 to what the listing has left", func() { town.BuyListing(cross(cur), l.ID, q) })
	}
	same("quantities")
	if bp.GoldCg >= 20*2000 || bp.GoldCg < 2000 {
		t.Fatalf("setup: pub gold %d", bp.GoldCg)
	}
	q := bp.GoldCg/2000 + 1 // one unit more than the gold buys
	abortsContains(t, "not enough gold", func() { town.BuyListing(cross(cur), l.ID, q) })
	same("gold")
	abortsContains(t, "no such listing", func() { town.BuyListing(cross(cur), l.ID+1000000, 1) })
	abortsContains(t, "no such listing", func() { town.BuyListing(cross(cur), 0, 1) })
	same("unknown id")
	testing.SetOriginSend(chain.NewCoins(chain.NewCoin("ugnot", 1)))
	abortsContains(t, "no coins", func() { town.BuyListing(cross(cur), l.ID, 1) })
	testing.SetOriginSend(chain.NewCoins())
	same("coins")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), true)
	testing.SetRealm(testing.NewUserRealm(p))
	abortsContains(t, "paused", func() { town.BuyListing(cross(cur), l.ID, 1) })
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), false)
	same("paused")
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/other"))
	abortsContains(t, "user call", func() { town.BuyListing(cross(cur), l.ID, 1) })
	same("realm caller")

	// inventory cap: a pub holding nearly 1000 grain. Four farms list their
	// harvest at 50 cg, a hops farm lists hops; the pub sells ale, brews
	// with listed grain and hops, and buys grain with its gold each day.
	ff := []address{user("ts-cap-farm-0"), user("ts-cap-farm-1"), user("ts-cap-farm-2"), user("ts-cap-farm-3"), user("ts-cap-hops")}
	cp := user("ts-cap-pub")
	setHour(h + 25)
	for i, a := range ff {
		testing.SetRealm(testing.NewUserRealm(a))
		town.CreateFarm(cross(cur), "Cap Farm")
		if i == 4 {
			town.SetCrop(cross(cur), townmath.CropHops)
		}
	}
	testing.SetRealm(testing.NewUserRealm(cp))
	town.CreateTavern(cross(cur), "Cap Pub")
	ids := [][]uint64{{}, {}, {}, {}, {}}
	// buy takes up to n units of good from the farms' open listings
	buy := func(good int, n int64) {
		for i := 0; i < len(ff) && n > 0; i++ {
			for j := 0; j < len(ids[i]) && n > 0; j++ {
				g, ok := town.GetListing(ids[i][j])
				if !ok || g.Good != good {
					continue
				}
				q := min64(g.Qty, n)
				town.BuyListing(cross(cur), g.ID, q)
				n -= q
			}
		}
	}
	const target = 980
	done := false
	for d := int64(1); d <= 40 && !done; d++ {
		setHour(h + 25 + d*24)
		for i, a := range ff {
			testing.SetRealm(testing.NewUserRealm(a))
			town.Settle(cross(cur), a.String())
			good := town.GoodGrain
			if i == 4 {
				good = town.GoodHops
			}
			if inv := town.GetTavern(a.String()).Inv[good]; inv > 0 && town.OpenListings(a.String()) < 5 {
				town.ListGoods(cross(cur), good, min64(inv, 200), 50)
				ids[i] = append(ids[i], newestListing(t).ID)
			}
		}
		testing.SetRealm(testing.NewUserRealm(cp))
		town.Settle(cross(cur), cp.String())
		if g := town.GetTavern(cp.String()); g.Stock <= 48 && g.Inv[town.GoodHops] < town.BrewHops && g.GoldCg >= 1000 {
			buy(town.GoodHops, town.BrewHops)
		}
		if g := town.GetTavern(cp.String()); g.Stock <= 48 && g.Inv[town.GoodHops] >= town.BrewHops && g.Inv[town.GoodGrain] >= town.BrewGrain {
			town.Brew(cross(cur))
		}
		g := town.GetTavern(cp.String())
		room := target - g.Inv[town.GoodGrain]
		if afford := (g.GoldCg - 1000) / 50; afford < room {
			room = afford
		}
		if room > 0 {
			buy(town.GoodGrain, room)
		}
		if town.GetTavern(cp.String()).Inv[town.GoodGrain] >= target {
			done = true
		}
	}
	if !done {
		t.Fatalf("setup: the pub reached only %d grain", town.GetTavern(cp.String()).Inv[town.GoodGrain])
	}
	// a grain listing with more than the room left (1000 - 980)
	var big town.Listing
	for d := int64(1); d <= 5 && big.Qty <= 1000-target; d++ {
		testing.SetRealm(testing.NewUserRealm(ff[0]))
		setHour(h + 25 + 41*24 + d*24)
		town.Settle(cross(cur), ff[0].String())
		if inv := town.GetTavern(ff[0].String()).Inv[town.GoodGrain]; inv > 1000-target && town.OpenListings(ff[0].String()) < 5 {
			town.ListGoods(cross(cur), town.GoodGrain, min64(inv, 200), 50)
			big = newestListing(t)
		}
	}
	if big.Qty <= 1000-target {
		t.Fatalf("setup: no listing above %d", 1000-target)
	}
	testing.SetRealm(testing.NewUserRealm(cp))
	town.Settle(cross(cur), cp.String())
	bc := town.GetTavern(cp.String())
	if room := 1000 - bc.Inv[town.GoodGrain]; room >= big.Qty || room < 0 {
		t.Fatalf("setup: room %d, listing %d", room, big.Qty)
	}
	cc, dc := town.GoldFlow()
	abortsContains(t, "inventory full", func() { town.BuyListing(cross(cur), big.ID, big.Qty) })
	if c, d := town.GoldFlow(); !sameFull(bc, town.GetTavern(cp.String())) || !sameListing(big.ID, big) || c != cc || d != dc {
		t.Fatalf("refused buy over the inventory cap changed state")
	}
	// exactly up to the cap is fine
	room := 1000 - bc.Inv[town.GoodGrain]
	if room > 0 && bc.GoldCg >= room*50 {
		town.BuyListing(cross(cur), big.ID, room)
		if town.GetTavern(cp.String()).Inv[town.GoodGrain] != 1000 {
			t.Fatalf("buy up to the cap")
		}
	}
	checkGold(t, "guards")

	// the same pub, pruned after 48 idle hours: the inventory refusals of
	// BuyGood and BuyListing leave it dormant with the totals unchanged
	idleAt := town.CurrentGameHour() + town.IdleAfterHours
	setHour(idleAt)
	testing.SetRealm(testing.NewUserRealm(user("ts-cap-keeper")))
	town.Prune(cross(cur), cp.String())
	setHour(idleAt + 5)
	testing.SetRealm(testing.NewUserRealm(cp))
	dp, td := town.GetTavern(cp.String()), townTotals()
	rest, ok := town.GetListing(big.ID)
	if !ok || dp.Dormant != 1 || dp.Inv[town.GoodGrain]+rest.Qty <= 1000 {
		t.Fatalf("setup: dormant cap pub %+v, listing left %d", *dp, rest.Qty)
	}
	abortsContains(t, "inventory full", func() { town.BuyGood(cross(cur), town.GoodGrain, 1001-dp.Inv[town.GoodGrain]) })
	abortsContains(t, "inventory full", func() { town.BuyListing(cross(cur), big.ID, rest.Qty) })
	if !sameFull(dp, town.GetTavern(cp.String())) || townTotals() != td || !sameListing(big.ID, rest) {
		t.Fatalf("refused buys changed the dormant pub or the totals")
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestCancelListing(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour()+1, 3)
	setHour(h)

	f := user("ts-cancel-farm")
	o := user("ts-cancel-other")
	p := user("ts-cancel-pub")
	testing.SetRealm(testing.NewUserRealm(p))
	town.CreateTavern(cross(cur), "Cancel Pub")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateFarm(cross(cur), "Cancel Other")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Cancel Farm")
	setHour(h + 24)
	town.Settle(cross(cur), f.String())
	town.ListGoods(cross(cur), town.GoodGrain, 30, 300)
	l := newestListing(t)
	testing.SetRealm(testing.NewUserRealm(p))
	town.BuyListing(cross(cur), l.ID, 12)
	l.Qty = 18

	// seller only
	bf, bo, bp := town.GetTavern(f.String()), town.GetTavern(o.String()), town.GetTavern(p.String())
	same := func(step string) {
		if !sameFull(bf, town.GetTavern(f.String())) || !sameFull(bo, town.GetTavern(o.String())) ||
			!sameFull(bp, town.GetTavern(p.String())) || !sameListing(l.ID, l) {
			t.Fatalf("%s changed state", step)
		}
	}
	abortsContains(t, "not your listing", func() { town.CancelListing(cross(cur), l.ID) })
	testing.SetRealm(testing.NewUserRealm(o))
	abortsContains(t, "not your listing", func() { town.CancelListing(cross(cur), l.ID) })
	abortsContains(t, "no such listing", func() { town.CancelListing(cross(cur), l.ID+1000000) })
	same("other callers")
	testing.SetRealm(testing.NewUserRealm(f))
	testing.SetOriginSend(chain.NewCoins(chain.NewCoin("ugnot", 1)))
	abortsContains(t, "no coins", func() { town.CancelListing(cross(cur), l.ID) })
	testing.SetOriginSend(chain.NewCoins())
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), true)
	testing.SetRealm(testing.NewUserRealm(f))
	abortsContains(t, "paused", func() { town.CancelListing(cross(cur), l.ID) })
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), false)
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/other"))
	abortsContains(t, "user call", func() { town.CancelListing(cross(cur), l.ID) })
	same("guards")

	// the remaining 18 return to the farm; the listing is removed
	testing.SetRealm(testing.NewUserRealm(f))
	n0 := town.ListingCount()
	c0, d0 := town.GoldFlow()
	town.CancelListing(cross(cur), l.ID)
	af := town.GetTavern(f.String())
	if af.Inv[town.GoodGrain] != bf.Inv[town.GoodGrain]+18 || af.OpenListings != 0 || af.GoldCg != bf.GoldCg {
		t.Fatalf("cancel: %+v -> %+v", *bf, *af)
	}
	if _, ok := town.GetListing(l.ID); ok || town.ListingCount() != n0-1 {
		t.Fatalf("cancelled listing not removed")
	}
	if c, d := town.GoldFlow(); c != c0 || d != d0 {
		t.Fatalf("cancel moved the gold flow")
	}
	abortsContains(t, "no such listing", func() { town.CancelListing(cross(cur), l.ID) })

	// storage cap: escrow returns only within FarmStorageCap (120). Harvest
	// the farm full, list 20 and 21, harvest it full again while they sit in
	// escrow, list 20 more (100 left): returning 21 would make 121 and is
	// refused, returning 20 makes exactly 120 and fits
	full := func(from int64) int64 {
		for d := from; d < from+10; d++ {
			setHour(h + d*24)
			town.Settle(cross(cur), f.String())
			if town.GetTavern(f.String()).Inv[town.GoodGrain] == town.FarmStorageCap {
				return d
			}
		}
		t.Fatalf("setup: farm never reached %d grain", town.FarmStorageCap)
		return 0
	}
	d := full(2)
	town.ListGoods(cross(cur), town.GoodGrain, 20, 500)
	a := newestListing(t)
	town.ListGoods(cross(cur), town.GoodGrain, 21, 500)
	b := newestListing(t)
	full(d + 1)
	town.ListGoods(cross(cur), town.GoodGrain, 20, 500)
	before := town.GetTavern(f.String())
	if before.Inv[town.GoodGrain] != 100 {
		t.Fatalf("setup: grain %d", before.Inv[town.GoodGrain])
	}
	abortsContains(t, "inventory full", func() { town.CancelListing(cross(cur), b.ID) })
	if !sameFull(before, town.GetTavern(f.String())) || !sameListing(b.ID, b) {
		t.Fatalf("refused cancel changed state")
	}
	town.CancelListing(cross(cur), a.ID)
	if g := town.GetTavern(f.String()); g.Inv[town.GoodGrain] != 120 || g.OpenListings != before.OpenListings-1 {
		t.Fatalf("cancel to exactly the cap: grain %d", g.Inv[town.GoodGrain])
	}
	if _, ok := town.GetListing(a.ID); ok {
		t.Fatalf("cancelled listing still open")
	}
	// at the cap nothing comes back, not even 1 unit
	town.ListGoods(cross(cur), town.GoodGrain, 1, 500)
	one := newestListing(t)
	town.CancelListing(cross(cur), one.ID) // 119 + 1 fits
	town.ListGoods(cross(cur), town.GoodGrain, 1, 500)
	one = newestListing(t)
	setHour(h + (d+30)*24) // harvests back to 120 with the unit in escrow
	town.Settle(cross(cur), f.String())
	if town.GetTavern(f.String()).Inv[town.GoodGrain] != 120 {
		t.Fatalf("setup: farm not full again")
	}
	abortsContains(t, "inventory full", func() { town.CancelListing(cross(cur), one.ID) })
	if !sameListing(one.ID, one) || !sameListing(b.ID, b) {
		t.Fatalf("refused cancels changed the listings")
	}
	checkGold(t, "cancel")

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestListingsPagination(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour()+1, 3)
	setHour(h)

	a, b, p := user("ts-page-a"), user("ts-page-b"), user("ts-page-pub")
	testing.SetRealm(testing.NewUserRealm(p))
	town.CreateTavern(cross(cur), "Page Pub")
	testing.SetRealm(testing.NewUserRealm(b))
	town.CreateFarm(cross(cur), "Page B")
	testing.SetRealm(testing.NewUserRealm(a))
	town.CreateFarm(cross(cur), "Page A")
	setHour(h + 24)
	base := town.ListingCount()
	var ids []uint64
	for i := int64(0); i < 5; i++ {
		town.ListGoods(cross(cur), town.GoodGrain, 1+i, 100+i)
		ids = append(ids, newestListing(t).ID)
	}
	testing.SetRealm(testing.NewUserRealm(b))
	for i := int64(0); i < 2; i++ {
		town.ListGoods(cross(cur), town.GoodGrain, 2, 200+i)
		ids = append(ids, newestListing(t).ID)
	}
	check := func(step string, want []uint64) {
		got := town.Listings(base, 50)
		if len(got) != len(want) {
			t.Fatalf("%s: %d listings from offset %d, want %d", step, len(got), base, len(want))
		}
		for i := 0; i < len(want); i++ {
			if got[i].ID != want[i] {
				t.Fatalf("%s: listing %d has ID %d, want %d", step, i, got[i].ID, want[i])
			}
		}
	}
	check("all", ids)
	if mid := town.Listings(base+2, 3); len(mid) != 3 || mid[0].ID != ids[2] || mid[2].ID != ids[4] {
		t.Fatalf("Listings(base+2, 3) = %v", mid)
	}
	// every page is ordered by ID
	prev := uint64(0)
	for off := 0; off < town.ListingCount(); off += 50 { // bounded by the listing count
		for _, l := range town.Listings(off, 50) {
			if l.ID <= prev {
				t.Fatalf("listing %d after %d", l.ID, prev)
			}
			prev = l.ID
		}
	}
	// clamps
	for _, c := range []int{0, -5, 1} {
		if got := town.Listings(base, c); len(got) != 1 || got[0].ID != ids[0] {
			t.Fatalf("Listings(base, %d) = %v", c, got)
		}
	}
	if got := town.Listings(0, 1000); len(got) != int(min64(50, int64(town.ListingCount()))) {
		t.Fatalf("Listings(0, 1000) returned %d", len(got))
	}
	if x, y := town.Listings(-3, 2), town.Listings(0, 2); len(x) != len(y) || x[0].ID != y[0].ID {
		t.Fatalf("negative offset not clamped")
	}
	if got := town.Listings(town.ListingCount()+10, 5); len(got) != 0 {
		t.Fatalf("offset past the end returned %d", len(got))
	}

	// removed listings vanish: a cancel and a sell-out
	testing.SetRealm(testing.NewUserRealm(a))
	town.CancelListing(cross(cur), ids[3])
	testing.SetRealm(testing.NewUserRealm(p))
	town.BuyListing(cross(cur), ids[5], 2)
	check("after removals", []uint64{ids[0], ids[1], ids[2], ids[4], ids[6]})
	if _, ok := town.GetListing(ids[3]); ok {
		t.Fatalf("cancelled listing still readable")
	}
	if _, ok := town.GetListing(ids[5]); ok {
		t.Fatalf("sold-out listing still readable")
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// Gold stays exact through listing trades: the fee is destroyed and counted,
// the transfer from buyer to seller creates and destroys nothing.
func TestGoldConservationWithListings(cur realm, t *testing.T) {
	checkGold(t, "start")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour()+1, 18)
	setHour(h)

	f1, f2, p1, p2 := user("ts-gold-f1"), user("ts-gold-f2"), user("ts-gold-p1"), user("ts-gold-p2")
	testing.SetRealm(testing.NewUserRealm(f1))
	town.CreateFarm(cross(cur), "Gold F1")
	testing.SetRealm(testing.NewUserRealm(f2))
	town.CreateFarm(cross(cur), "Gold F2")
	town.SetCrop(cross(cur), townmath.CropHops)
	testing.SetRealm(testing.NewUserRealm(p1))
	town.CreateTavern(cross(cur), "Gold P1")
	testing.SetRealm(testing.NewUserRealm(p2))
	town.CreateTavern(cross(cur), "Gold P2")
	checkGold(t, "creates")

	fees := int64(0)
	trades := 0
	for d := int64(1); d <= 6; d++ {
		setHour(h + d*24)
		testing.SetRealm(testing.NewUserRealm(f1))
		town.Settle(cross(cur), f1.String())
		town.ListGoods(cross(cur), town.GoodGrain, min64(town.GetTavern(f1.String()).Inv[town.GoodGrain], 40), 77+d)
		lg := newestListing(t)
		testing.SetRealm(testing.NewUserRealm(f2))
		town.Settle(cross(cur), f2.String())
		town.ListGoods(cross(cur), town.GoodHops, min64(town.GetTavern(f2.String()).Inv[town.GoodHops], 20), 133)
		lh := newestListing(t)
		checkGold(t, "listed")

		testing.SetRealm(testing.NewUserRealm(p1))
		town.Settle(cross(cur), p1.String()) // the settle's revenue and tax are not trades
		c0, d0 := town.GoldFlow()
		town.BuyListing(cross(cur), lg.ID, lg.Qty/2) // partial fill
		fee := townmath.MulBps(lg.Qty/2*lg.PriceCg, town.ListingFeeBps)
		if c, dd := town.GoldFlow(); c != c0 || dd != d0+fee {
			t.Fatalf("partial fill flow: created %d -> %d, destroyed %d -> %d, fee %d", c0, c, d0, dd, fee)
		}
		testing.SetRealm(testing.NewUserRealm(p2))
		town.Settle(cross(cur), p2.String())
		c1, d1 := town.GoldFlow()
		town.BuyListing(cross(cur), lh.ID, lh.Qty) // full fill
		fee2 := townmath.MulBps(lh.Qty*lh.PriceCg, town.ListingFeeBps)
		if c, dd := town.GoldFlow(); c != c1 || dd != d1+fee2 {
			t.Fatalf("full fill flow: created %d -> %d, destroyed %d -> %d, fee %d", c1, c, d1, dd, fee2)
		}
		fees += fee + fee2
		trades += 2
		checkGold(t, "trades")
		testing.SetRealm(testing.NewUserRealm(f1))
		town.CancelListing(cross(cur), lg.ID) // the rest goes back
		checkGold(t, "cancel")
	}
	if trades != 12 || fees <= 0 {
		t.Fatalf("setup: %d trades, %d fees", trades, fees)
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestOpenListingsCountsPerSeller(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour()+1, 3)
	setHour(h)

	a, b, p := user("ts-open-a"), user("ts-open-b"), user("ts-open-pub")
	testing.SetRealm(testing.NewUserRealm(p))
	town.CreateTavern(cross(cur), "Open Pub")
	testing.SetRealm(testing.NewUserRealm(b))
	town.CreateFarm(cross(cur), "Open B")
	testing.SetRealm(testing.NewUserRealm(a))
	town.CreateFarm(cross(cur), "Open A")
	setHour(h + 24)
	if town.OpenListings(a.String()) != 0 || town.OpenListings(p.String()) != 0 ||
		town.OpenListings(user("ts-open-nobody").String()) != 0 {
		t.Fatalf("open listings before any listing")
	}
	var la []uint64
	for i := 0; i < 3; i++ {
		town.ListGoods(cross(cur), town.GoodGrain, 2, 100)
		la = append(la, newestListing(t).ID)
	}
	testing.SetRealm(testing.NewUserRealm(b))
	var lb []uint64
	for i := 0; i < 2; i++ {
		town.ListGoods(cross(cur), town.GoodGrain, 2, 100)
		lb = append(lb, newestListing(t).ID)
	}
	if town.OpenListings(a.String()) != 3 || town.OpenListings(b.String()) != 2 {
		t.Fatalf("open listings %d and %d", town.OpenListings(a.String()), town.OpenListings(b.String()))
	}
	// a partial fill keeps the count, a sell-out lowers it; a cancel lowers it
	testing.SetRealm(testing.NewUserRealm(p))
	town.BuyListing(cross(cur), la[0], 1)
	if town.OpenListings(a.String()) != 3 {
		t.Fatalf("partial fill changed the count")
	}
	town.BuyListing(cross(cur), la[0], 1)
	testing.SetRealm(testing.NewUserRealm(b))
	town.CancelListing(cross(cur), lb[1])
	if town.OpenListings(a.String()) != 2 || town.OpenListings(b.String()) != 1 || town.OpenListings(p.String()) != 0 {
		t.Fatalf("after sell-out and cancel: %d and %d", town.OpenListings(a.String()), town.OpenListings(b.String()))
	}
	// the cap is per seller: A fills to 5 while B has 1, and a freed slot can
	// be used again
	testing.SetRealm(testing.NewUserRealm(a))
	for i := 0; i < 3; i++ {
		town.ListGoods(cross(cur), town.GoodGrain, 1, 100)
		la = append(la, newestListing(t).ID)
	}
	abortsContains(t, "at most 5 open listings", func() { town.ListGoods(cross(cur), town.GoodGrain, 1, 100) })
	testing.SetRealm(testing.NewUserRealm(b))
	town.ListGoods(cross(cur), town.GoodGrain, 1, 100)
	testing.SetRealm(testing.NewUserRealm(a))
	town.CancelListing(cross(cur), la[1])
	town.ListGoods(cross(cur), town.GoodGrain, 1, 100)
	if town.OpenListings(a.String()) != 5 || town.OpenListings(b.String()) != 2 ||
		town.GetTavern(a.String()).OpenListings != 5 {
		t.Fatalf("final counts %d and %d", town.OpenListings(a.String()), town.OpenListings(b.String()))
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}
