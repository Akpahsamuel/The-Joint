package town_test

import (
	"testing"
	"time"

	"gno.land/p/tavern/townmath"
	town "gno.land/r/tavern/town"
)

// Gold flow: every change of any business's gold is counted as created
// (customer revenue, Town Farm purchases from farms) or destroyed (tax,
// hires, Town Farm sales to pubs), so the gold of all businesses always
// equals their start capital plus created minus destroyed.

// checkGold fails unless RecountGold equals start capital + created - destroyed.
func checkGold(t *testing.T, step string) {
	t.Helper()
	// every stored business holds gold, dormant pubs included (TownStats
	// counts only the pubs in the town totals)
	n := int64(town.BusinessCount())
	if n > 2000 {
		t.Fatalf("%s: %d businesses, more than RecountGold visits", step, n)
	}
	c, d := town.GoldFlow()
	if c < 0 || d < 0 {
		t.Fatalf("%s: negative flow created %d destroyed %d", step, c, d)
	}
	want := n*town.GetParams().StartGoldCg + c - d
	if got := town.RecountGold(2000); got != want {
		t.Fatalf("%s: recount %d, want %d businesses * start + %d created - %d destroyed = %d",
			step, got, n, c, d, want)
	}
}

func TestGoldConservation(cur realm, t *testing.T) {
	checkGold(t, "start") // holds for everything earlier tests did too
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := (town.CurrentGameHour()/24+1)*24 + 20 // evening: customers

	a := user("gold-pub-a")
	b := user("gold-pub-b")
	f := user("gold-farm")
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)
	testing.SetRealm(testing.NewUserRealm(a))
	town.CreateTavern(cross(cur), "Gold A")
	town.Hire(cross(cur))
	checkGold(t, "create and hire")
	testing.SetRealm(testing.NewUserRealm(b))
	town.CreateTavern(cross(cur), "Gold B")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Gold Farm")
	checkGold(t, "creates")

	c0, d0 := town.GoldFlow()
	taxed, sold, bought := false, false, false
	days := 0
	for d := int64(1); d <= 120 && !(taxed && days >= 3); d++ {
		days++
		ctx = testing.GetContext()
		ctx.Time = time.Unix(hourUnix(h+d*24), 0)
		testing.SetContext(ctx)
		testing.SetRealm(testing.NewUserRealm(a))
		town.Settle(cross(cur), a.String())
		if ga := town.GetTavern(a.String()); ga.Inv[town.GoodGrain] < 12 && ga.Stock <= 48 {
			town.BuyGood(cross(cur), town.GoodGrain, 12)
			bought = true
		}
		if ga := town.GetTavern(a.String()); ga.Inv[town.GoodHops] < 3 && ga.Stock <= 48 {
			town.BuyGood(cross(cur), town.GoodHops, 3)
		}
		if ga := town.GetTavern(a.String()); ga.Inv[town.GoodGrain] >= 12 && ga.Inv[town.GoodHops] >= 3 && ga.Stock <= 48 {
			town.Brew(cross(cur))
		}
		checkGold(t, "pub a")
		testing.SetRealm(testing.NewUserRealm(b))
		town.Settle(cross(cur), b.String())
		if gb := town.GetTavern(b.String()); gb.GoldCg > 3000 {
			town.BuyGood(cross(cur), town.GoodHops, 5)
		}
		if d == 2 {
			if gb := town.GetTavern(b.String()); gb.GoldCg >= town.HireCostCg {
				town.Hire(cross(cur))
			}
		}
		checkGold(t, "pub b")
		testing.SetRealm(testing.NewUserRealm(f))
		town.Settle(cross(cur), f.String())
		if gf := town.GetTavern(f.String()); gf.Inv[town.GoodGrain] >= 10 {
			town.SellGood(cross(cur), town.GoodGrain, 10)
			sold = true
		}
		checkGold(t, "farm")
		if town.GetTavern(a.String()).LastTaxDay != 0 {
			taxed = true
		}
	}
	if !taxed || !sold || !bought {
		t.Fatalf("setup: taxed %v sold %v bought %v in %d days", taxed, sold, bought, days)
	}
	c1, d1 := town.GoldFlow()
	if c1 <= c0 || d1 <= d0 {
		t.Fatalf("flow did not move: created %d -> %d, destroyed %d -> %d", c0, c1, d0, d1)
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// Each action moves exactly one counter by exactly the gold it moved.
func TestGoldFlowPerAction(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := (town.CurrentGameHour()/24+1)*24 + 18

	p := user("flow-pub")
	f := user("flow-farm")
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)

	// creates: start capital is the baseline, not a flow
	c, d := town.GoldFlow()
	testing.SetRealm(testing.NewUserRealm(p))
	town.CreateTavern(cross(cur), "Flow Inn")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Flow Farm")
	if c2, d2 := town.GoldFlow(); c2 != c || d2 != d {
		t.Fatalf("creates moved the flow")
	}

	// hire: destroyed += 12000
	testing.SetRealm(testing.NewUserRealm(p))
	town.Hire(cross(cur))
	if c2, d2 := town.GoldFlow(); c2 != c || d2 != d+town.HireCostCg {
		t.Fatalf("hire: created %d -> %d, destroyed %d -> %d", c, c2, d, d2)
	}
	c, d = town.GoldFlow()

	// buy: destroyed += the gold paid
	g0 := town.GetTavern(p.String()).GoldCg
	town.BuyGood(cross(cur), town.GoodGrain, 7)
	paid := g0 - town.GetTavern(p.String()).GoldCg
	if c2, d2 := town.GoldFlow(); paid <= 0 || c2 != c || d2 != d+paid {
		t.Fatalf("buy: paid %d, created %d -> %d, destroyed %d -> %d", paid, c, c2, d, d2)
	}
	c, d = town.GoldFlow()

	// sell: created += the gold received
	testing.SetRealm(testing.NewUserRealm(f))
	g0 = town.GetTavern(f.String()).GoldCg
	town.SellGood(cross(cur), town.GoodGrain, 3)
	got := town.GetTavern(f.String()).GoldCg - g0
	if c2, d2 := town.GoldFlow(); got <= 0 || c2 != c+got || d2 != d {
		t.Fatalf("sell: got %d, created %d -> %d, destroyed %d -> %d", got, c, c2, d, d2)
	}
	c, d = town.GoldFlow()

	// a settle with customers: created += the revenue (no tax unless a tax day)
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+2), 0)
	testing.SetContext(ctx)
	b := town.GetTavern(p.String())
	town.Settle(cross(cur), p.String())
	a := town.GetTavern(p.String())
	tax := int64(0)
	if a.LastTaxDay != b.LastTaxDay {
		tax = townmath.MulBps(b.GoldCg, town.EventToday().TaxBps)
	}
	revenue := a.GoldCg - b.GoldCg + tax
	if c2, d2 := town.GoldFlow(); revenue <= 0 || c2 != c+revenue || d2 != d+tax {
		t.Fatalf("settle: revenue %d tax %d, created %d -> %d, destroyed %d -> %d", revenue, tax, c, c2, d, d2)
	}
	c, d = town.GoldFlow()

	// a farm settle moves no gold
	town.Settle(cross(cur), f.String())
	if c2, d2 := town.GoldFlow(); c2 != c || d2 != d {
		t.Fatalf("farm settle moved the flow")
	}
	checkGold(t, "per action")

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// Refused actions move no gold and no flow.
func TestGoldFlowRefusedActions(cur realm, t *testing.T) {
	p := user("flow-refused")
	testing.SetRealm(testing.NewUserRealm(p))
	town.CreateTavern(cross(cur), "Refused Inn")
	c, d := town.GoldFlow()
	// 100 hops at no less than 299 cg each never fit a fresh pub's 24000 cg,
	// and pass its daily limit of 120: refused by the gold check alone
	abortsContains(t, "not enough gold", func() { town.BuyGood(cross(cur), town.GoodHops, 100) })
	abortsContains(t, "quantity", func() { town.BuyGood(cross(cur), town.GoodGrain, 0) })
	if c2, d2 := town.GoldFlow(); c2 != c || d2 != d {
		t.Fatalf("refused buys moved the flow")
	}
	town.Hire(cross(cur))
	c, d = town.GoldFlow()
	abortsContains(t, "already has a barmaid", func() { town.Hire(cross(cur)) })
	if c2, d2 := town.GoldFlow(); c2 != c || d2 != d {
		t.Fatalf("refused actions moved the flow")
	}
	checkGold(t, "refused")
}

func TestRecountGoldLimitClamp(cur realm, t *testing.T) {
	o := user("gold-clamp")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Clamp Gold")
	one := town.RecountGold(1)
	for _, l := range []int{0, -5} {
		if got := town.RecountGold(l); got != one {
			t.Fatalf("RecountGold(%d) = %d, want RecountGold(1) = %d", l, got, one)
		}
	}
	if first := town.BusinessOwners(0, 1); len(first) != 1 || one != town.GetTavern(first[0]).GoldCg {
		t.Fatalf("RecountGold(1) = %d is not the gold of the first business %v", one, first)
	}
	if one < 0 || one > town.RecountGold(2000) {
		t.Fatalf("RecountGold(1) = %d", one)
	}
	if town.RecountGold(5000) != town.RecountGold(2000) {
		t.Fatalf("RecountGold(5000) != RecountGold(2000)")
	}
}
