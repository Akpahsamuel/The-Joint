package town_test

import (
	"testing"
	"time"

	"gno.land/p/tavern/townmath"
	town "gno.land/r/tavern/town"
)

// This file sorts first so its test runs before any other test creates a
// pub: a lone pub needs an empty town (realm state carries over between
// tests).

// A lone pub gets the whole pool. Price 1200 keeps the pool (elasticity
// factor 800 bps) under the seat and stock caps, so every customer is served
// and served*1000 + carry is the day's whole pool in milli customers.
func TestLonePubGetsWholePool(cur realm, t *testing.T) {
	if p, _, _, _ := town.TownStats(); p != 0 {
		t.Fatalf("setup: %d pubs exist; this test must run before any other pub is created", p)
	}
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour(), 23)
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)

	o := user("lone-pub")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Lone Inn")
	town.SetPrice(cross(cur), 1200)
	before := town.GetTavern(o.String())

	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+24), 0) // hours 0..23 of the next day
	testing.SetContext(ctx)
	v := viewPool()
	town.Settle(cross(cur), o.String())
	after := town.GetTavern(o.String())
	milli := checkSettled(t, v, before, after, 24)

	k, scale := town.GetPoolParams()
	boost := town.EventOnDay((h + 1) / 24).BoostBps
	whole := int64(0)
	for hod := 0; hod < 24; hod++ {
		pool := townmath.PoolCustomersMilli(hod, 1, k, scale)
		pool = townmath.MulBps(pool, townmath.PriceFactorBps(1200, town.ReferencePriceCg))
		pool = townmath.MulBps(pool, boost)
		if milli[hod] != pool {
			t.Fatalf("hour %d: share %d milli, whole pool %d", hod, milli[hod], pool)
		}
		whole += pool
	}
	served := before.Stock - after.Stock
	if served*1000+after.Carry != whole || served <= 0 {
		t.Fatalf("served %d carry %d, want the whole pool %d milli", served, after.Carry, whole)
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}
