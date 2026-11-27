package town_test

import (
	"chain"
	"chain/banker"
	"strconv"
	"testing"

	"gno.land/p/joint/townmath"
	town "gno.land/r/joint/town"
	villagers "gno.land/r/joint/villagers"
)

// GNOT shop: neon, a floor (seats) and a villager pack. Payment splits into
// the live season pot and the treasury. Gold is not created or destroyed.

func realmAddr() address {
	return chain.PackageAddress(townRealmPath)
}

func ugnotOf(addr address) int64 {
	return banker.NewReadonlyBanker().GetCoin(addr, "ugnot")
}

func noCoins() {
	testing.SetOriginSend(chain.NewCoins())
}

func sendUgnot(amt int64) {
	testing.SetOriginSend(chain.NewCoins(chain.NewCoin("ugnot", amt)))
}

func TestBuyItemSplit(cur realm, t *testing.T) {
	o := user("shop-split")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	bps := town.GetParams().PotBps
	if bps != 7000 {
		town.SetPotBps(cross(cur), 7000)
	}
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Neon Inn")
	if town.GetTavern(o.String()).HasNeon {
		t.Fatalf("new pub already has neon")
	}
	pot0, tre0 := town.PotNow(), town.TreasuryNow()
	created, destroyed := town.GoldFlow()
	price := town.ShopPrice(town.ItemNeon)
	if price != town.PriceNeonUgnot || price != 2_000_000 {
		t.Fatalf("neon price %d", price)
	}
	sendUgnot(price)
	town.BuyItem(cross(cur), town.ItemNeon)
	noCoins()
	// The test VM does not credit the realm on SetOriginSend.
	testing.IssueCoins(realmAddr(), chain.NewCoins(chain.NewCoin("ugnot", price)))

	pot, tre := townmath.SplitPayment(price, 7000)
	if pot != 1_400_000 || tre != 600_000 {
		t.Fatalf("split of 2000000 at 7000 = %d/%d", pot, tre)
	}
	if town.PotNow() != pot0+pot || town.TreasuryNow() != tre0+tre {
		t.Fatalf("pot %d (want %d), treasury %d (want %d)", town.PotNow(), pot0+pot, town.TreasuryNow(), tre0+tre)
	}
	g := town.GetTavern(o.String())
	if !g.HasNeon || g.HasFloor || g.Seats != town.StartSeats {
		t.Fatalf("neon buy changed the pub: %+v", *g)
	}
	c2, d2 := town.GoldFlow()
	if c2 != created || d2 != destroyed {
		t.Fatalf("shop moved gold flow %d/%d -> %d/%d", created, destroyed, c2, d2)
	}
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	if bps != 7000 {
		town.SetPotBps(cross(cur), bps)
	}
}

func TestBuyItemWrongAmount(cur realm, t *testing.T) {
	o := user("shop-amount")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Amount Inn")
	pot0, tre0 := town.PotNow(), town.TreasuryNow()
	price := town.PriceNeonUgnot
	for _, amt := range []int64{price - 1, price + 1, 0, price * 2} {
		if amt == 0 {
			noCoins()
		} else {
			sendUgnot(amt)
		}
		abortsContains(t, "town:", func() { town.BuyItem(cross(cur), town.ItemNeon) })
	}
	noCoins()
	// zero send is its own case (no coin attached)
	abortsContains(t, "town: send exactly one coin", func() { town.BuyItem(cross(cur), town.ItemNeon) })
	g := town.GetTavern(o.String())
	if g.HasNeon || g.HasFloor || town.PotNow() != pot0 || town.TreasuryNow() != tre0 {
		t.Fatalf("rejected buy changed state: neon %v pot %d treasury %d", g.HasNeon, town.PotNow(), town.TreasuryNow())
	}
}

func TestBuyItemWrongDenom(cur realm, t *testing.T) {
	o := user("shop-denom")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Denom Inn")
	pot0 := town.PotNow()
	testing.SetOriginSend(chain.NewCoins(chain.NewCoin("uatom", town.PriceNeonUgnot)))
	abortsContains(t, "town: only ugnot", func() { town.BuyItem(cross(cur), town.ItemNeon) })
	noCoins()
	if town.GetTavern(o.String()).HasNeon || town.PotNow() != pot0 {
		t.Fatalf("wrong denom changed state")
	}
}

func TestBuyItemFromRealmCaller(cur realm, t *testing.T) {
	o := user("shop-realm")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Realm Inn")
	pot0 := town.PotNow()
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/shopcaller"))
	sendUgnot(town.PriceNeonUgnot)
	abortsContains(t, "town: must be a direct user call", func() { town.BuyItem(cross(cur), town.ItemNeon) })
	noCoins()
	if town.GetTavern(o.String()).HasNeon || town.PotNow() != pot0 {
		t.Fatalf("realm caller changed state")
	}
}

func TestBuyItemPaused(cur realm, t *testing.T) {
	o := user("shop-paused")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Paused Inn")
	pot0, tre0 := town.PotNow(), town.TreasuryNow()
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), true)
	testing.SetRealm(testing.NewUserRealm(o))
	sendUgnot(town.PriceNeonUgnot)
	abortsContains(t, "town: game is paused", func() { town.BuyItem(cross(cur), town.ItemNeon) })
	noCoins()
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), false)
	if town.GetTavern(o.String()).HasNeon || town.PotNow() != pot0 || town.TreasuryNow() != tre0 {
		t.Fatalf("paused buy changed state")
	}
}

func TestBuyItemOncePerTavern(cur realm, t *testing.T) {
	o := user("shop-once")
	f := user("shop-once-farm")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Once Inn")
	sendUgnot(town.PriceNeonUgnot)
	town.BuyItem(cross(cur), town.ItemNeon)
	sendUgnot(town.PriceNeonUgnot)
	abortsContains(t, "town: already has neon", func() { town.BuyItem(cross(cur), town.ItemNeon) })
	sendUgnot(town.PriceFloorUgnot)
	town.BuyItem(cross(cur), town.ItemFloor)
	sendUgnot(town.PriceFloorUgnot)
	abortsContains(t, "town: already has floor", func() { town.BuyItem(cross(cur), town.ItemFloor) })
	noCoins()
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Once Farm")
	sendUgnot(town.PriceNeonUgnot)
	abortsContains(t, "town: joints only", func() { town.BuyItem(cross(cur), town.ItemNeon) })
	sendUgnot(town.PriceFloorUgnot)
	abortsContains(t, "town: joints only", func() { town.BuyItem(cross(cur), town.ItemFloor) })
	noCoins()
	sendUgnot(1)
	abortsContains(t, "town: unknown item", func() { town.BuyItem(cross(cur), "chair") })
	noCoins()
	if town.ShopPrice("chair") != 0 || town.ShopPrice(town.ItemPack) != town.PricePackUgnot {
		t.Fatalf("ShopPrice wrong")
	}
}

func TestFloorAddsSeats(cur realm, t *testing.T) {
	o := user("shop-floor")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Floor Inn")
	before := town.GetTavern(o.String())
	_, _, w0, _ := town.TownStats()
	if before.HasFloor || before.Seats != town.StartSeats {
		t.Fatalf("new pub seats %+v", *before)
	}
	sendUgnot(town.PriceFloorUgnot)
	town.BuyItem(cross(cur), town.ItemFloor)
	noCoins()
	g := town.GetTavern(o.String())
	wantSeats := town.StartSeats + town.FloorSeatsBonus
	wantW := expectWeight(g.PriceCg, g.Rep, wantSeats, g.HasBarmaid)
	if !g.HasFloor || g.Seats != wantSeats || g.Weight != wantW || g.Weight <= before.Weight {
		t.Fatalf("floor: seats %d weight %d (was %d), want seats %d weight %d", g.Seats, g.Weight, before.Weight, wantSeats, wantW)
	}
	_, _, w1, _ := town.TownStats()
	if w1 != w0+g.Weight-before.Weight {
		t.Fatalf("town weight %d -> %d, pub weight rose %d", w0, w1, g.Weight-before.Weight)
	}
	if !g.HasFloor || g.HasNeon {
		t.Fatalf("floor set neon or missed the flag")
	}
}

func TestPackMintsVillager(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	villagersReady(cur, t)
	buyer := user("shop-pack")
	n := villagers.Count()
	testing.SetRealm(testing.NewUserRealm(buyer))
	sendUgnot(town.PricePackUgnot)
	town.BuyItem(cross(cur), town.ItemPack)
	noCoins()
	if villagers.Count() != n+1 {
		t.Fatalf("count %d, want %d", villagers.Count(), n+1)
	}
	id1 := strconv.Itoa(villagers.Count())
	if villagers.OwnerOf(id1) != buyer {
		t.Fatalf("owner %s, want %s", villagers.OwnerOf(id1), buyer)
	}
	v1 := villagers.GetVillager(id1)
	if v1.Seed == 0 || v1.Seed == 1 {
		t.Fatalf("pack seed %d looks constant", v1.Seed)
	}
	testing.SetHeight(testing.GetContext().Height + 5)
	sendUgnot(town.PricePackUgnot)
	town.BuyItem(cross(cur), town.ItemPack)
	noCoins()
	id2 := strconv.Itoa(villagers.Count())
	v2 := villagers.GetVillager(id2)
	if villagers.Count() != n+2 || villagers.OwnerOf(id2) != buyer {
		t.Fatalf("second pack count %d owner %s", villagers.Count(), villagers.OwnerOf(id2))
	}
	if v2.Seed == v1.Seed || v2.Traits == v1.Traits {
		t.Fatalf("two packs gave the same seed or traits: %d %v / %d %v", v1.Seed, v1.Traits, v2.Seed, v2.Traits)
	}
}

func TestPackUnpredictableSeed(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	villagersReady(cur, t)
	buyer := user("shop-seed")
	testing.SetRealm(testing.NewUserRealm(buyer))
	h1 := testing.GetContext().Height
	sendUgnot(town.PricePackUgnot)
	town.BuyItem(cross(cur), town.ItemPack)
	noCoins()
	s1 := villagers.GetVillager(strconv.Itoa(villagers.Count())).Seed
	testing.SetHeight(h1 + 9)
	sendUgnot(town.PricePackUgnot)
	town.BuyItem(cross(cur), town.ItemPack)
	noCoins()
	s2 := villagers.GetVillager(strconv.Itoa(villagers.Count())).Seed
	if s1 == s2 || s1 == 0 || s2 == 0 {
		t.Fatalf("seeds %d and %d after a height change", s1, s2)
	}
}

func TestWithdrawTreasuryOnlyTreasury(cur realm, t *testing.T) {
	someone := user("shop-not-treasury")
	treas := user("shop-treasury")
	o := user("shop-fund")
	// Unset (or a previous suite test may already have set one): a stranger
	// is never the treasury until this test sets it.
	if town.Treasury() == "" {
		testing.SetRealm(testing.NewUserRealm(someone))
		abortsContains(t, "town: treasury only", func() { town.WithdrawTreasury(cross(cur)) })
	}
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetTreasury(cross(cur), treas)
	if town.Treasury() != treas {
		t.Fatalf("treasury %s", town.Treasury())
	}
	testing.SetRealm(testing.NewUserRealm(someone))
	abortsContains(t, "town: treasury only", func() { town.WithdrawTreasury(cross(cur)) })
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/shopcaller"))
	abortsContains(t, "town: must be a direct user call", func() { town.WithdrawTreasury(cross(cur)) })

	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Fund Inn")
	sendUgnot(town.PriceNeonUgnot)
	town.BuyItem(cross(cur), town.ItemNeon)
	noCoins()
	amt := town.TreasuryNow()
	if amt <= 0 {
		t.Fatalf("treasury %d after a sale", amt)
	}
	realm0 := ugnotOf(realmAddr())
	if realm0 < amt {
		testing.IssueCoins(realmAddr(), chain.NewCoins(chain.NewCoin("ugnot", amt)))
	}
	user0 := ugnotOf(treas)
	realm1 := ugnotOf(realmAddr())
	testing.SetRealm(testing.NewUserRealm(treas))
	sendUgnot(1)
	abortsContains(t, "town: this function takes no coins", func() { town.WithdrawTreasury(cross(cur)) })
	noCoins()
	if town.TreasuryNow() != amt {
		t.Fatalf("rejected withdraw changed treasury to %d", town.TreasuryNow())
	}
	town.WithdrawTreasury(cross(cur))
	if town.TreasuryNow() != 0 {
		t.Fatalf("treasury %d after withdraw", town.TreasuryNow())
	}
	if ugnotOf(treas) != user0+amt || ugnotOf(realmAddr()) != realm1-amt {
		t.Fatalf("coins moved user %d->%d realm %d->%d, amt %d", user0, ugnotOf(treas), realm1, ugnotOf(realmAddr()), amt)
	}
	abortsContains(t, "town: nothing to withdraw", func() { town.WithdrawTreasury(cross(cur)) })
}

func TestSetTreasuryAdmin(cur realm, t *testing.T) {
	addr := user("shop-set-treasury")
	before := town.Treasury()
	testing.SetRealm(testing.NewUserRealm(user("shop-mallory")))
	abortsContains(t, "town: admin only", func() { town.SetTreasury(cross(cur), addr) })
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/other"))
	abortsContains(t, "town: admin only", func() { town.SetTreasury(cross(cur), addr) })
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	sendUgnot(1)
	abortsContains(t, "town: this function takes no coins", func() { town.SetTreasury(cross(cur), addr) })
	noCoins()
	abortsContains(t, "town: treasury address is empty", func() { town.SetTreasury(cross(cur), address("")) })
	if town.Treasury() != before {
		t.Fatalf("treasury changed after rejected sets: %s", town.Treasury())
	}
	town.SetTreasury(cross(cur), addr)
	if town.Treasury() != addr {
		t.Fatalf("treasury %s, want %s", town.Treasury(), addr)
	}
	// An empty address cannot be stored. Restore only a previous real one.
	if before != "" {
		town.SetTreasury(cross(cur), before)
		if town.Treasury() != before {
			t.Fatalf("could not restore treasury")
		}
	}
}

func TestGoldConservationUnchangedByShop(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	villagersReady(cur, t)
	o := user("shop-gold")
	buyer := user("shop-gold-pack")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Gold Shop")
	checkGold(t, "after create")
	created, destroyed := town.GoldFlow()
	recount := town.RecountGold(2000)
	sendUgnot(town.PriceNeonUgnot)
	town.BuyItem(cross(cur), town.ItemNeon)
	noCoins()
	checkGold(t, "after neon")
	c2, d2 := town.GoldFlow()
	if c2 != created || d2 != destroyed || town.RecountGold(2000) != recount {
		t.Fatalf("neon moved gold: flow %d/%d recount %d -> %d/%d %d", created, destroyed, recount, c2, d2, town.RecountGold(2000))
	}
	testing.SetRealm(testing.NewUserRealm(buyer))
	sendUgnot(town.PricePackUgnot)
	town.BuyItem(cross(cur), town.ItemPack)
	noCoins()
	checkGold(t, "after pack")
	c3, d3 := town.GoldFlow()
	if c3 != created || d3 != destroyed || town.RecountGold(2000) != recount {
		t.Fatalf("pack moved gold: flow %d/%d recount %d -> %d/%d %d", created, destroyed, recount, c3, d3, town.RecountGold(2000))
	}
}
