package town_test

import (
	"chain"
	"testing"
	"time"

	"gno.land/p/joint/townmath"
	"gno.land/p/nt/ufmt/v0"
	town "gno.land/r/joint/town"
)

// Shared customer pool settlement and the snapshot ring. Each test switches
// to 10 s per game hour after the current anchor and restores 60 at the end.
// Expected demand comes from the townmath formulas (see poolHourMilli and
// expectMilli in helpers_test.gno), never from realm output.

// Two equal pubs created in the same hour see the same ring for every hour
// before the settle hour, and the settle hour (hour of day 3) has no
// customers, so the second settle sees exactly what the first saw.
func TestTwoEqualPubsSplit(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour(), 6)
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)

	p := user("split-p")
	q := user("split-q")
	testing.SetRealm(testing.NewUserRealm(p))
	town.CreateTavern(cross(cur), "Split P")
	testing.SetRealm(testing.NewUserRealm(q))
	town.CreateTavern(cross(cur), "Split Q")
	bp := town.GetTavern(p.String())
	bq := town.GetTavern(q.String())

	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+21), 0) // hours 7..23, then 0..3 of the next day
	testing.SetContext(ctx)
	vp := viewPool()
	town.Settle(cross(cur), p.String())
	vq := viewPool()
	town.Settle(cross(cur), q.String())
	ap := town.GetTavern(p.String())
	aq := town.GetTavern(q.String())
	mp := checkSettled(t, vp, bp, ap, 21)
	mq := checkSettled(t, vq, bq, aq, 21)
	if ap.GoldCg != aq.GoldCg || ap.Stock != aq.Stock || ap.Rep != aq.Rep || ap.Carry != aq.Carry ||
		ap.SeasonScore != aq.SeasonScore || ap.Weight != aq.Weight {
		t.Fatalf("equal pubs differ: %+v vs %+v", *ap, *aq)
	}
	k, scale := town.GetPoolParams()
	demand := false
	for i := 0; i < len(mp); i++ {
		hr := h + 1 + int64(i)
		if mp[i] != mq[i] {
			t.Fatalf("hour %d: shares %d and %d differ", hr, mp[i], mq[i])
		}
		// both pubs together take at most the hour's pool
		s := vp.slots[hr%24]
		if !s.set || s.hour != hr {
			s = poolSlot{pubs: vp.pubs, w: vp.w, pw: vp.pw}
		}
		if s.w <= 0 {
			s.w = 1
		}
		if mp[i] > 0 {
			demand = true
		}
		boost := town.EventOnDay(hr / 24).BoostBps
		if whole := poolHourMilli(s, s.w, int(hr%24), boost, k, scale); 2*mp[i] > whole {
			t.Fatalf("hour %d: two shares of %d exceed the pool %d", hr, mp[i], whole)
		}
		// in a town of exactly two equal pubs: each gets less than a lone pub,
		// together at least a lone pub
		lone := poolHourMilli(poolSlot{pubs: 1, w: bp.Weight, pw: 600 * bp.Weight}, bp.Weight, int(hr%24), boost, k, scale)
		pair := poolHourMilli(poolSlot{pubs: 2, w: 2 * bp.Weight, pw: 2 * 600 * bp.Weight}, bp.Weight, int(hr%24), boost, k, scale)
		if lone > 0 && (pair >= lone || 2*pair < lone) {
			t.Fatalf("hour %d: pair share %d vs lone pool %d", hr, pair, lone)
		}
	}
	if !demand {
		t.Fatalf("setup: no demand in 21 hours")
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// Price 500 against 700: the cheaper pub has the larger weight and so a
// larger share of every hour's pool.
func TestCheaperPubGetsMore(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour(), 8)
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)

	c := user("cheap-c")
	d := user("dear-d")
	testing.SetRealm(testing.NewUserRealm(c))
	town.CreateTavern(cross(cur), "Cheap Inn")
	town.SetPrice(cross(cur), 500)
	testing.SetRealm(testing.NewUserRealm(d))
	town.CreateTavern(cross(cur), "Dear Inn")
	town.SetPrice(cross(cur), 700)
	bc := town.GetTavern(c.String())
	bd := town.GetTavern(d.String())
	if bc.Weight <= bd.Weight {
		t.Fatalf("weight at 500 (%d) not above 700 (%d)", bc.Weight, bd.Weight)
	}

	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+4), 0) // hours 9..12
	testing.SetContext(ctx)
	vc := viewPool()
	town.Settle(cross(cur), c.String())
	vd := viewPool()
	town.Settle(cross(cur), d.String())
	mc := checkSettled(t, vc, bc, town.GetTavern(c.String()), 4)
	md := checkSettled(t, vd, bd, town.GetTavern(d.String()), 4)
	for i := 0; i < 4; i++ {
		if mc[i] <= md[i] {
			t.Fatalf("hour %d: cheap share %d not above dear %d", i, mc[i], md[i])
		}
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// Two pubs raise their price: the town's average price rises, so the whole
// pool shrinks (elasticity on the pool, not only on the pubs' weights).
func TestAveragePriceElasticity(cur realm, t *testing.T) {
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

	e := user("elastic-e")
	f := user("elastic-f")
	testing.SetRealm(testing.NewUserRealm(e))
	town.CreateTavern(cross(cur), "Elastic E")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateTavern(cross(cur), "Elastic F")
	v1 := viewPool()
	_, _, _, price1 := town.TownStats()
	// 700 keeps a real weight (price factor 6333 bps), so the weighted
	// average moves
	testing.SetRealm(testing.NewUserRealm(e))
	town.SetPrice(cross(cur), 700)
	testing.SetRealm(testing.NewUserRealm(f))
	town.SetPrice(cross(cur), 700)
	v2 := viewPool()
	if _, _, _, price2 := town.TownStats(); price2-price1 != 200 || v2.pubs != v1.pubs {
		t.Fatalf("price total moved by %d, want 200", price2-price1)
	}
	if v2.pw/v2.w <= v1.pw/v1.w {
		t.Fatalf("weighted average price did not rise: %d -> %d", v1.pw/v1.w, v2.pw/v2.w)
	}
	// the town pool of an evening hour, from the totals before and after (a
	// weight equal to the total takes the whole pool)
	all1 := poolHourMilli(poolSlot{pubs: v1.pubs, w: v1.w, pw: v1.pw}, v1.w, 19, 10000, v1.k, v1.scale)
	all2 := poolHourMilli(poolSlot{pubs: v2.pubs, w: v2.w, pw: v2.pw}, v2.w, 19, 10000, v2.k, v2.scale)
	if all2 >= all1 {
		t.Fatalf("pool did not fall: %d -> %d milli", all1, all2)
	}

	before := town.GetTavern(e.String())
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+3), 0) // hours 18..20
	testing.SetContext(ctx)
	v := viewPool()
	town.Settle(cross(cur), e.String())
	after := town.GetTavern(e.String())
	milli := checkSettled(t, v, before, after, 3)
	// the same hours without the pool elasticity give a different share, so
	// the check above proves the realm applies it
	if v.pw/v.w == town.ReferencePriceCg {
		t.Fatalf("setup: average price is exactly the reference price")
	}
	noElastic := int64(0)
	for i := int64(0); i < 3; i++ {
		hr := h + 1 + i
		pool := townmath.PoolCustomersMilli(int(hr%24), v.pubs, v.k, v.scale)
		pool = townmath.MulBps(pool, town.EventOnDay(hr/24).BoostBps)
		noElastic += townmath.PubShareMilli(pool, before.Weight, v.w)
	}
	if noElastic == sumOf(milli) {
		t.Fatalf("elasticity made no difference: %d vs %d milli", noElastic, sumOf(milli))
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// Over a full day of fractional shares, nothing is lost to rounding: the
// customers served plus the final carry equal the summed milli demand.
// Price 1200 keeps the share far below the seat and stock caps.
func TestCarryKeepsFractions(cur realm, t *testing.T) {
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

	o := user("carry-pub")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Carry Inn")
	town.SetPrice(cross(cur), 1200)
	before := town.GetTavern(o.String())
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+24), 0)
	testing.SetContext(ctx)
	v := viewPool()
	town.Settle(cross(cur), o.String())
	after := town.GetTavern(o.String())
	milli := checkSettled(t, v, before, after, 24)

	served := before.Stock - after.Stock
	total := sumOf(milli)
	if served*1000+after.Carry != total+before.Carry {
		t.Fatalf("served %d + carry %d != %d milli demanded", served, after.Carry, total)
	}
	floors := int64(0)
	for i := 0; i < len(milli); i++ {
		floors += milli[i] / 1000
	}
	if served <= floors {
		t.Fatalf("setup: carry saved nothing (served %d, per-hour floors %d)", served, floors)
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// Hours nobody touched use the last snapshot written before them; the hour
// of the settle uses the current totals.
func TestRingStaleHourFallback(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	x := nextHourOfDay(town.CurrentGameHour(), 16)

	a := user("ring-a")
	b := user("ring-b")
	c := user("ring-c")
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(x), 0)
	testing.SetContext(ctx)
	testing.SetRealm(testing.NewUserRealm(a))
	town.CreateTavern(cross(cur), "Ring A")
	before := town.GetTavern(a.String())

	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(x+1), 0)
	testing.SetContext(ctx)
	testing.SetRealm(testing.NewUserRealm(b))
	town.CreateTavern(cross(cur), "Ring B")
	pB, _, wB, _ := town.TownStats()
	prB := town.TownPriceWeight()
	if hh, pp, ww, pr, set := town.PoolSnapshot(x + 1); !set || hh != x+1 || pp != pB || ww != wB || pr != prB {
		t.Fatalf("hour %d slot = (%d %d %d %d %v), want the totals (%d %d %d)", x+1, hh, pp, ww, pr, set, pB, wB, prB)
	}

	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(x+5), 0)
	testing.SetContext(ctx)
	testing.SetRealm(testing.NewUserRealm(c))
	town.CreateTavern(cross(cur), "Ring C")
	town.SetPrice(cross(cur), 300)
	for hr := x + 2; hr <= x+4; hr++ {
		if hh, _, _, _, set := town.PoolSnapshot(hr); set && hh == hr {
			t.Fatalf("setup: hour %d was written", hr)
		}
	}

	v := viewPool()
	town.Settle(cross(cur), a.String())
	milli := checkSettled(t, v, before, town.GetTavern(a.String()), 5)

	k, scale := town.GetPoolParams()
	snapB := poolSlot{pubs: pB, w: wB, pw: prB}
	now := poolSlot{pubs: v.pubs, w: v.w, pw: v.pw}
	for i := int64(0); i < 5; i++ {
		hr := x + 1 + i
		boost := town.EventOnDay(hr / 24).BoostBps
		want := poolHourMilli(snapB, before.Weight, int(hr%24), boost, k, scale)
		if hr == x+5 {
			want = poolHourMilli(now, before.Weight, int(hr%24), boost, k, scale)
		}
		if milli[i] != want {
			t.Fatalf("hour %d: share %d, want %d", hr, milli[i], want)
		}
	}
	// the fallback is visible: hour x+2 with the totals of the settle hour
	// would give a different share
	stale := poolHourMilli(snapB, before.Weight, int((x+2)%24), town.EventOnDay((x+2)/24).BoostBps, k, scale)
	fresh := poolHourMilli(now, before.Weight, int((x+2)%24), town.EventOnDay((x+2)/24).BoostBps, k, scale)
	if stale == fresh {
		t.Fatalf("setup: stale and current snapshots give the same share %d", stale)
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// A write that would store the same values for the same hour is skipped.
func TestSnapshotSkipsUnchangedWrite(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour(), 12)
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)

	o := user("skip-pub")
	testing.SetRealm(testing.NewUserRealm(o))
	w0 := town.SnapshotWrites()
	town.CreateTavern(cross(cur), "Skip Inn")
	w1 := town.SnapshotWrites()
	if w1 != w0+1 {
		t.Fatalf("create wrote %d snapshots, want 1", w1-w0)
	}
	// same hour, same totals: settles and a same-price SetPrice write nothing
	town.Settle(cross(cur), o.String())
	town.Settle(cross(cur), o.String())
	town.SetPrice(cross(cur), 600)
	if town.SnapshotWrites() != w1 {
		t.Fatalf("unchanged touches wrote %d snapshots", town.SnapshotWrites()-w1)
	}
	// a real change writes once
	town.SetPrice(cross(cur), 650)
	if town.SnapshotWrites() != w1+1 {
		t.Fatalf("price change wrote %d snapshots, want 1", town.SnapshotWrites()-w1)
	}
	_, pp, ww, pr, _ := town.PoolSnapshot(h)
	p, _, w, _ := town.TownStats()
	tp := town.TownPriceWeight()
	if pp != p || ww != w || pr != tp {
		t.Fatalf("slot (%d %d %d) != totals (%d %d %d)", pp, ww, pr, p, w, tp)
	}
	// a new hour writes its slot even with unchanged totals
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+1), 0)
	testing.SetContext(ctx)
	town.Settle(cross(cur), o.String())
	if town.SnapshotWrites() <= w1+1 {
		t.Fatalf("new hour wrote no snapshot")
	}
	if hh, _, _, _, set := town.PoolSnapshot(h + 1); !set || hh != h+1 {
		t.Fatalf("hour %d slot not written", h+1)
	}
	w2 := town.SnapshotWrites()
	town.Settle(cross(cur), o.String())
	if town.SnapshotWrites() != w2 {
		t.Fatalf("second settle in the hour wrote a snapshot")
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// After 1000 idle hours only the last 24 are credited, from the pool.
func TestSettleAbandonedWithPool(cur realm, t *testing.T) {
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

	o := user("pool-abandoned")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Idle Inn")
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
	milli := checkSettled(t, v, before, after, 24)
	if len(milli) != 24 || sumOf(milli) <= 0 {
		t.Fatalf("credited %d hours, demand %d", len(milli), sumOf(milli))
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// A second settle in the same hour changes nothing: not the pub, not the
// totals, not the ring.
func TestSettleIdempotentSameHour(cur realm, t *testing.T) {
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

	o := user("pool-idem")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Again Inn")
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+3)+5, 0) // mid-hour
	testing.SetContext(ctx)
	town.Settle(cross(cur), o.String())
	first := town.GetTavern(o.String())
	v1 := viewPool()
	n1 := town.SnapshotWrites()
	town.Settle(cross(cur), o.String())
	second := town.GetTavern(o.String())
	v2 := viewPool()
	if !sameBusiness(first, second) || v1 != v2 || town.SnapshotWrites() != n1 {
		t.Fatalf("second settle in the same hour changed state: %+v -> %+v", *first, *second)
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestPoolParamsAdminOnlyBounds(cur realm, t *testing.T) {
	k0, s0 := town.GetPoolParams()
	if k0 != 2 || s0 != 10000 || k0 != townmath.PoolExponentK || s0 != townmath.PoolScaleBps {
		t.Fatalf("defaults (%d, %d), want (2, 10000)", k0, s0)
	}
	testing.SetRealm(testing.NewUserRealm(user("pool-mallory")))
	abortsContains(t, "admin only", func() { town.SetPoolK(cross(cur), 3) })
	abortsContains(t, "admin only", func() { town.SetPoolScaleBps(cross(cur), 20000) })
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/other"))
	abortsContains(t, "admin only", func() { town.SetPoolK(cross(cur), 3) })

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	testing.SetOriginSend(chain.NewCoins(chain.NewCoin("ugnot", 1)))
	abortsContains(t, "no coins", func() { town.SetPoolK(cross(cur), 3) })
	abortsContains(t, "no coins", func() { town.SetPoolScaleBps(cross(cur), 20000) })
	testing.SetOriginSend(chain.NewCoins())
	for _, k := range []int{0, 4, -1, 1 << 30} {
		abortsContains(t, "pool k must be 1 to 3", func() { town.SetPoolK(cross(cur), k) })
	}
	for _, s := range []int64{4999, 30001, 0, -10000} {
		abortsContains(t, "pool scale must be 5000 to 30000", func() { town.SetPoolScaleBps(cross(cur), s) })
	}
	if k, s := town.GetPoolParams(); k != k0 || s != s0 {
		t.Fatalf("params changed after aborts: (%d, %d)", k, s)
	}

	town.SetPoolK(cross(cur), 1)
	town.SetPoolScaleBps(cross(cur), 5000)
	if k, s := town.GetPoolParams(); k != 1 || s != 5000 {
		t.Fatalf("low bounds not applied: (%d, %d)", k, s)
	}
	town.SetPoolK(cross(cur), 3)
	town.SetPoolScaleBps(cross(cur), 30000)
	if k, s := town.GetPoolParams(); k != 3 || s != 30000 {
		t.Fatalf("high bounds not applied: (%d, %d)", k, s)
	}
	// restore defaults for later tests
	town.SetPoolK(cross(cur), k0)
	town.SetPoolScaleBps(cross(cur), s0)
	if k, s := town.GetPoolParams(); k != k0 || s != s0 {
		t.Fatalf("params not restored: (%d, %d)", k, s)
	}
}

// A festival day multiplies the pool by 1.7. A height is picked that makes
// an untouched day a festival (as TestTaxOncePerDay does for a tax day).
func TestEventScalesPool(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+300000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	day := town.CurrentGameHour()/24 + 1
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(day*24+8), 0)
	testing.SetContext(ctx)
	if _, ok := town.DaySeed(day); ok {
		t.Fatalf("setup: day %d already seeded", day)
	}
	base := town.LastSeed()
	found := int64(0)
	for hgt := int64(5000); hgt < 7000; hgt++ { // about 15% of heights give a festival
		if townmath.EventForDay(townmath.Mix(base^uint64(hgt)), day).Kind == townmath.EventFestival {
			found = hgt
			break
		}
	}
	if found == 0 {
		t.Fatalf("no festival height found")
	}
	testing.SetHeight(found)

	// a crowd of other pubs, so the test pub's share stays far below its
	// 18 starting ale and no stock cap bites, however many pubs earlier
	// tests made (alone, a lone pub would get the whole pool)
	for i := 0; i < 12; i++ {
		testing.SetRealm(testing.NewUserRealm(user(ufmt.Sprintf("festival-crowd-%d", i))))
		town.CreateTavern(cross(cur), ufmt.Sprintf("Crowd Inn %d", i))
	}
	o := user("festival-pub")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Festive Inn") // a create stores no seed
	before := town.GetTavern(o.String())
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(day*24+11), 0) // hours 9..11
	testing.SetContext(ctx)
	v := viewPool()
	town.Settle(cross(cur), o.String())
	ev := town.EventToday()
	if ev.Kind != townmath.EventFestival || ev.BoostBps != 17000 {
		t.Fatalf("setup: today is not a festival: %+v", ev)
	}
	after := town.GetTavern(o.String())
	milli := checkSettled(t, v, before, after, 3)

	// the same hours on a quiet day, same totals
	snap := poolSlot{pubs: v.pubs, w: v.w, pw: v.pw}
	for i := 0; i < 3; i++ {
		quiet := poolHourMilli(snap, before.Weight, 9+i, 10000, v.k, v.scale)
		lo := quiet*17000/10000 - 3
		hi := quiet*17000/10000 + 3
		if quiet <= 0 || milli[i] < lo || milli[i] > hi {
			t.Fatalf("hour %d: festival share %d, quiet %d (want 1.7x within rounding)", 9+i, milli[i], quiet)
		}
	}
	// small shares: no cap, so the realm served exactly the festival demand
	if (before.Stock-after.Stock)*1000+after.Carry != sumOf(milli) {
		t.Fatalf("served %d carry %d, want %d milli", before.Stock-after.Stock, after.Carry, sumOf(milli))
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// unweightedHourMilli is poolHourMilli with the plain per-pub average price
// (price total / pubs), the formula the weighted average replaced. Tests use
// it only to show a scenario would expose the old exploit.
func unweightedHourMilli(pubs, w, priceTotal, weight int64, hod int, k int, scale int64) int64 {
	pool := townmath.PoolCustomersMilli(hod, pubs, k, scale)
	pool = townmath.MulBps(pool, townmath.PriceFactorBps(priceTotal/pubs, town.ReferencePriceCg))
	return townmath.PubShareMilli(pool, weight, w)
}

// Cheap dust pubs priced at 1200 have almost no weight, so with the
// weight-weighted average they barely move the town's price: 3 of them
// joining 10 honest pubs cost each honest pub less than 5 percent of its
// demand (pool growth from the extra pubs included). The plain per-pub
// average would have cost far more.
func TestDustPubsDoNotStarvePool(cur realm, t *testing.T) {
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

	honest := []string{"dust-h0", "dust-h1", "dust-h2", "dust-h3", "dust-h4", "dust-h5", "dust-h6", "dust-h7", "dust-h8", "dust-h9"}
	for i := 0; i < len(honest); i++ {
		testing.SetRealm(testing.NewUserRealm(user(honest[i])))
		town.CreateTavern(cross(cur), "Honest Inn")
	}
	h0 := user("dust-h0")
	wh := town.GetTavern(h0.String()).Weight
	vA := viewPool()
	_, _, _, priceA := town.TownStats()

	// Add dust pubs (tiny weight, top price) until the plain per-pub average
	// would cost the honest pub 5% or more in every hour checked. How many that
	// takes depends on how many pubs earlier tests left in the town, so the
	// count is found here instead of being fixed (at most 24).
	plainHurts := func(vB poolView, priceB int64) bool {
		for hod := 17; hod <= 21; hod++ {
			oldBefore := unweightedHourMilli(vA.pubs, vA.w, priceA, wh, hod, vA.k, vA.scale)
			oldAfter := unweightedHourMilli(vB.pubs, vB.w, priceB, wh, hod, vB.k, vB.scale)
			if oldAfter*100 >= oldBefore*95 {
				return false
			}
		}
		return true
	}
	added := 0
	var vB poolView
	var priceB int64
	for added < 24 {
		d := user(ufmt.Sprintf("dust-d%d", added))
		testing.SetRealm(testing.NewUserRealm(d))
		town.CreateTavern(cross(cur), "Dust Inn")
		town.SetPrice(cross(cur), 1200)
		if dw := town.GetTavern(d.String()).Weight; dw*10 > wh {
			t.Fatalf("setup: dust weight %d not tiny against %d", dw, wh)
		}
		added++
		vB = viewPool()
		_, _, _, priceB = town.TownStats()
		if added >= 3 && plainHurts(vB, priceB) {
			break
		}
	}
	if vB.pubs != vA.pubs+int64(added) {
		t.Fatalf("setup: %d pubs joined, want %d", vB.pubs-vA.pubs, added)
	}
	if !plainHurts(vB, priceB) {
		t.Fatalf("setup: %d dust pubs still do not move the plain average; the scenario proves nothing", added)
	}

	for hod := 17; hod <= 21; hod++ {
		before := poolHourMilli(poolSlot{pubs: vA.pubs, w: vA.w, pw: vA.pw}, wh, hod, 10000, vA.k, vA.scale)
		after := poolHourMilli(poolSlot{pubs: vB.pubs, w: vB.w, pw: vB.pw}, wh, hod, 10000, vB.k, vB.scale)
		if before <= 0 || after*100 < before*95 {
			t.Fatalf("hour %d: honest share %d -> %d milli with %d dust pubs, fell 5%% or more", hod, before, after, added)
		}
	}

	// the realm settles an honest pub with the weighted average
	before := town.GetTavern(h0.String())
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h+3), 0) // hours 18..20
	testing.SetContext(ctx)
	v := viewPool()
	town.Settle(cross(cur), h0.String())
	checkSettled(t, v, before, town.GetTavern(h0.String()), 3)

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// Pubs with the same price and reputation: the weighted average of their
// prices is that price exactly (each adds price x weight and weight).
func TestWeightedAverageEqualsPlainWhenEqual(cur realm, t *testing.T) {
	_, _, w0, _ := town.TownStats()
	pw0 := town.TownPriceWeight()
	names := []string{"wavg-a", "wavg-b", "wavg-c"}
	for i := 0; i < len(names); i++ {
		testing.SetRealm(testing.NewUserRealm(user(names[i])))
		town.CreateTavern(cross(cur), "Even Inn")
		town.SetPrice(cross(cur), 750)
	}
	w := town.GetTavern(user("wavg-a").String()).Weight
	for i := 1; i < len(names); i++ {
		if town.GetTavern(user(names[i]).String()).Weight != w {
			t.Fatalf("setup: unequal weights")
		}
	}
	_, _, w1, _ := town.TownStats()
	pw1 := town.TownPriceWeight()
	if w1-w0 != 3*w || pw1-pw0 != 3*750*w || (pw1-pw0)/(w1-w0) != 750 {
		t.Fatalf("weight delta %d price x weight delta %d (pub weight %d)", w1-w0, pw1-pw0, w)
	}
	// and in the test formula: a town of only these pubs averages 750
	s := poolSlot{pubs: 3, w: 3 * w, pw: 3 * 750 * w}
	k, scale := town.GetPoolParams()
	want := townmath.MulBps(townmath.PoolCustomersMilli(19, 3, k, scale), townmath.PriceFactorBps(750, town.ReferencePriceCg))
	if got := poolHourMilli(s, 3*w, 19, 10000, k, scale); got != want {
		t.Fatalf("pool of equal pubs %d, want %d", got, want)
	}
}

// Creates, price changes, hires and settles: the maintained price x weight
// total always equals a full recount.
func TestPriceWeightTotalNeverDrifts(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+100000, 0)
	testing.SetContext(ctx)
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour(), 16)
	ctx = testing.GetContext()
	ctx.Time = time.Unix(hourUnix(h), 0)
	testing.SetContext(ctx)

	a := user("pw-a")
	b := user("pw-b")
	c := user("pw-c")
	testing.SetRealm(testing.NewUserRealm(a))
	town.CreateTavern(cross(cur), "Pw A")
	town.SetPrice(cross(cur), 450)
	checkRecount(t)
	testing.SetRealm(testing.NewUserRealm(b))
	town.CreateTavern(cross(cur), "Pw B")
	town.Hire(cross(cur))
	town.SetPrice(cross(cur), 950)
	testing.SetRealm(testing.NewUserRealm(c))
	town.CreateFarm(cross(cur), "Pw C")
	checkRecount(t)

	// a day of sales moves reputation (and so weights) on every settle
	repA := town.GetTavern(a.String()).Rep
	for i := int64(1); i <= 24; i += 4 {
		ctx = testing.GetContext()
		ctx.Time = time.Unix(hourUnix(h+i), 0)
		testing.SetContext(ctx)
		town.Settle(cross(cur), a.String())
		town.Settle(cross(cur), b.String())
		checkRecount(t)
	}
	if town.GetTavern(a.String()).Rep == repA {
		t.Fatalf("setup: reputation of A never moved")
	}
	testing.SetRealm(testing.NewUserRealm(a))
	town.SetPrice(cross(cur), 1200)
	testing.SetRealm(testing.NewUserRealm(b))
	town.SetPrice(cross(cur), 200)
	checkRecount(t)

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// The settle's cached pool calculator gives the same share as the
// PoolCustomersMilli formula for several pub counts, k values and scales,
// including the scale bounds.
func TestCachedShareMatchesPoolFormula(cur realm, t *testing.T) {
	k0, s0 := town.GetPoolParams()
	pubs := []int64{1, 2, 2, 3, 10, 10, 37, 1, 250, 1000}
	w := int64(58800)
	tw := int64(400000)
	pw := 610 * tw
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	for _, k := range []int{1, 2, 3} {
		for _, sc := range []int64{town.MinPoolScaleBps, 10000, 17777, town.MaxPoolScaleBps} {
			town.SetPoolK(cross(cur), k)
			town.SetPoolScaleBps(cross(cur), sc)
			for _, hod := range []int{0, 3, 12, 20} {
				for _, boost := range []int64{7000, 10000, 17000} {
					got := town.PoolSharesMilli(hod, pubs, tw, pw, w, boost)
					for i := 0; i < len(pubs); i++ {
						want := poolHourMilli(poolSlot{pubs: pubs[i], w: tw, pw: pw}, w, hod, boost, k, sc)
						if got[i] != want {
							t.Fatalf("k %d scale %d hour %d boost %d pubs %d: cached %d, formula %d",
								k, sc, hod, boost, pubs[i], got[i], want)
						}
					}
				}
			}
		}
	}
	if got := town.PoolSharesMilli(20, make([]int64, 100), tw, pw, w, 10000); len(got) != 64 {
		t.Fatalf("list not bounded: %d", len(got))
	}
	town.SetPoolK(cross(cur), k0)
	town.SetPoolScaleBps(cross(cur), s0)
}
