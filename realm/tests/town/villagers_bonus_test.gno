package town_test

import (
	"testing"

	"gno.land/p/tavern/townmath"
	town "gno.land/r/tavern/town"
	villagers "gno.land/r/tavern/villagers"
)

// The regular bonus in settlement: every crew villager still owned by the
// pub owner and not resting brings townmath.RegularBonus(mood, loyalty,
// hour of day) extra customers in each settled hour, added after the carry
// step. The mood of a whole game day is the mood at hour 20 of that day,
// clamped into the hours the settle credits.

// crewView is what a settle reads about a pub's crew, captured right before
// the settle: each filled slot's villager record, whether the pub owner
// still owns it, and the hour its rest ends.
type crewView struct {
	set   [3]bool
	v     [3]villagers.Villager
	owned [3]bool
	rest  [3]int64
}

func viewCrew(owner address) crewView {
	var c crewView
	g := town.GetTavern(owner.String())
	for i := 0; i < 3; i++ {
		if g.Crew[i] == "" {
			continue
		}
		c.set[i] = true
		c.v[i] = villagers.GetVillager(g.Crew[i])
		c.owned[i] = villagers.OwnerOf(g.Crew[i]) == owner
		c.rest[i] = g.CrewRestUntil[i]
	}
	return c
}

// sampleHour is the hour whose mood counts for game day `day` in a settle
// that credits from..now: hour 20 of the day, clamped into the day's
// credited hours.
func sampleHour(day, from, now int64) int64 {
	lo, hi := day*24, day*24+23
	if lo < from {
		lo = from
	}
	if hi > now {
		hi = now
	}
	s := day*24 + 20
	if s < lo {
		s = lo
	}
	if s > hi {
		s = hi
	}
	return s
}

// moodAt is a villager's mood at hour h from its record.
func moodAt(v villagers.Villager, h int64) int {
	return townmath.Mood(townmath.Decay(v.Needs, villagers.CombinedMods(v.Traits), h-v.NeedsAt))
}

// expectBonus returns the extra customers of each hour from..now, written
// from the design rule.
func expectBonus(c crewView, from, now int64) []int64 {
	out := []int64{}
	for h := from; h <= now; h++ {
		s := sampleHour(h/24, from, now)
		b := int64(0)
		for i := 0; i < 3; i++ {
			if !c.set[i] || !c.owned[i] || h < c.rest[i] {
				continue
			}
			b += townmath.RegularBonus(moodAt(c.v[i], s), c.v[i].Loyalty, int(h%24))
		}
		out = append(out, b)
	}
	return out
}

// settleBy settles owner's pub as the current caller (the test body sets
// it) and returns the record before, after, and the pool view and crew view
// the settle read.
func settleBy(cur realm, owner address) (before, after *town.Tavern, v poolView, c crewView) {
	before = town.GetTavern(owner.String())
	c = viewCrew(owner)
	v = viewPool()
	town.Settle(cross(cur), owner.String())
	after = town.GetTavern(owner.String())
	return before, after, v, c
}

func TestRegularBonusInSettle(cur realm, t *testing.T) {
	o := user("rb-owner")
	q := user("rb-control")
	k := user("rb-keeper")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	h := crewClock(cur, 6) // hour 6 of a day
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	villagersReady(cur, t)
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Regulars Inn")
	town.SetPrice(cross(cur), 1200)
	testing.SetRealm(testing.NewUserRealm(q))
	town.CreateTavern(cross(cur), "Control Inn")
	town.SetPrice(cross(cur), 1200)
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	v1 := mintVillager(cur, t, o, 904) // happy at hour 18, okay at 20 (see below)
	v2 := mintVillager(cur, t, o, 902)
	v3 := mintVillager(cur, t, o, 903)
	testing.SetRealm(testing.NewUserRealm(o))
	town.AssignVillager(cross(cur), v1)
	town.AssignVillager(cross(cur), v2)
	town.AssignVillager(cross(cur), v3)
	for i := 0; i < 6; i++ {
		town.BuyRound(cross(cur), v1) // loyalty 3 -> 9
	}
	town.BuyRound(cross(cur), v2) // loyalty 3 -> 5
	town.BuyRound(cross(cur), v2)
	if villagers.GetVillager(v1).Loyalty != 9 || villagers.GetVillager(v2).Loyalty != 5 || villagers.GetVillager(v3).Loyalty != 3 {
		t.Fatalf("setup: loyalties %d %d %d", villagers.GetVillager(v1).Loyalty, villagers.GetVillager(v2).Loyalty, villagers.GetVillager(v3).Loyalty)
	}

	// Hours 7..17 bring no regulars.
	testing.SetRealm(testing.NewUserRealm(k))
	setHour(h + 11)
	before, after, v, c := settleBy(cur, o)
	bonus := expectBonus(c, h+1, h+11)
	if sumOf(bonus) != 0 {
		t.Fatalf("bonus outside the evening: %v", bonus)
	}
	checkSettled(t, v, before, after, 11)
	qb, qa, qv, _ := settleBy(cur, q)
	checkSettled(t, qv, qb, qa, 11)

	// The design's sample rule: the mood of hour 20 counts for every hour of
	// the day. Here v1 is happy at hour 18 and only okay at 20, so a per-hour
	// mood would give a different bonus.
	if moodAt(c.v[0], h+12) == moodAt(c.v[0], h+14) {
		t.Fatalf("setup: v1 mood %d at both 18 and 20; the sample rule is not exercised", moodAt(c.v[0], h+12))
	}

	// Hours 18..19 (sample hour clamped to 19), then 20..22 (sample 20).
	for _, end := range []int64{h + 13, h + 16} {
		setHour(end)
		before, after, v, c = settleBy(cur, o)
		hours := end - before.LastHour
		bonus = expectBonus(c, before.LastHour+1, end)
		if sumOf(bonus) <= 0 {
			t.Fatalf("setup: no regulars expected in hours %d..%d (%v)", before.LastHour+1, end, bonus)
		}
		checkSettledBonus(t, v, before, after, hours, bonus)
		// The same pub without its crew would have earned less.
		plain := expectSettled(t, v, before, hours, end, nil)
		if plain.gold >= after.GoldCg || plain.stock <= after.Stock {
			t.Fatalf("setup: the regulars were not served (gold %d vs %d without crew, stock %d vs %d)",
				after.GoldCg, plain.gold, after.Stock, plain.stock)
		}
		// The control pub without a crew settles as before.
		qb, qa, qv, _ = settleBy(cur, q)
		checkSettled(t, qv, qb, qa, hours)
	}
	// Exact bonus values of the evening.
	if got := townmath.RegularBonus(townmath.MoodHappy, 9, 20) + townmath.RegularBonus(townmath.MoodHappy, 5, 20) +
		townmath.RegularBonus(townmath.MoodHappy, 3, 20); got != 3 {
		t.Fatalf("RegularBonus sum %d", got)
	}

	// Hour 23 and the next morning bring no regulars.
	setHour(h + 35) // hour 17 of the next day
	before, after, v, c = settleBy(cur, o)
	if b := expectBonus(c, h+17, h+35); sumOf(b) != 0 {
		t.Fatalf("bonus outside the evening: %v", b)
	}
	checkSettled(t, v, before, after, 19)

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// A villager transferred away brings nothing to its old pub, which keeps it
// listed (stale) until it is unassigned or taken over.
func TestBonusSkipsTransferredVillager(cur realm, t *testing.T) {
	o := user("rt-owner")
	x := user("rt-buyer")
	k := user("rt-keeper")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	h := crewClock(cur, 16)
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	villagersReady(cur, t)
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Stale Inn")
	town.SetPrice(cross(cur), 1200)
	testing.SetRealm(testing.NewUserRealm(x))
	town.CreateTavern(cross(cur), "Buyer Inn")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	v := mintVillager(cur, t, o, 911)
	testing.SetRealm(testing.NewUserRealm(o))
	town.AssignVillager(cross(cur), v)
	for i := 0; i < 6; i++ {
		town.BuyRound(cross(cur), v)
	}
	setHour(h + 1)
	town.Settle(cross(cur), o.String())
	villagers.TransferFrom(cross(cur), o, x, v)

	testing.SetRealm(testing.NewUserRealm(k))
	setHour(h + 6) // hours 18..22
	before, after, pv, c := settleBy(cur, o)
	if c.owned[0] || !c.set[0] {
		t.Fatalf("setup: crew view %+v", c)
	}
	if b := expectBonus(c, h+2, h+6); sumOf(b) != 0 {
		t.Fatalf("a transferred villager has a bonus %v", b)
	}
	owned := c
	owned.owned[0] = true
	would := expectBonus(owned, h+2, h+6)
	if sumOf(would) <= 0 {
		t.Fatalf("setup: the villager would bring no regulars even if owned")
	}
	if w := expectSettled(t, pv, before, 5, h+6, would); w.gold == after.GoldCg {
		t.Fatalf("setup: the bonus would not show in gold")
	}
	checkSettled(t, pv, before, after, 5)
	if town.CrewOf(o.String())[0] != v || town.VillagerHome(v) != o.String() {
		t.Fatalf("a settle dropped the stale villager: %v %q", town.CrewOf(o.String()), town.VillagerHome(v))
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// A dormant pub earns nothing, regulars included, and makes no crew reads.
func TestBonusSkipsDormantPub(cur realm, t *testing.T) {
	o := user("rd-owner")
	k := user("rd-keeper")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	h := crewClock(cur, 16)
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	villagersReady(cur, t)
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Sleepy Inn")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	v := mintVillager(cur, t, o, 921)
	testing.SetRealm(testing.NewUserRealm(o))
	town.AssignVillager(cross(cur), v)
	for i := 0; i < 6; i++ {
		town.BuyRound(cross(cur), v)
	}

	testing.SetRealm(testing.NewUserRealm(k))
	setHour(h + town.IdleAfterHours)
	town.Prune(cross(cur), o.String())
	if town.GetTavern(o.String()).Dormant != 1 {
		t.Fatalf("setup: pub not dormant")
	}
	// The next evening: a third party's settle credits nothing.
	setHour(h + town.IdleAfterHours + 6)
	r0, w0 := town.CrewReads()
	before := town.GetTavern(o.String())
	town.Settle(cross(cur), o.String())
	after := town.GetTavern(o.String())
	if after.GoldCg != before.GoldCg || after.Stock != before.Stock || after.Rep != before.Rep ||
		after.Carry != before.Carry || after.Dormant != 1 || after.LastHour != h+town.IdleAfterHours+6 {
		t.Fatalf("a dormant pub earned: %+v -> %+v", *before, *after)
	}
	if r1, w1 := town.CrewReads(); r1 != r0 || w1 != w0 {
		t.Fatalf("a dormant settle read the crew: (%d %d) -> (%d %d)", r0, w0, r1, w1)
	}
	// The owner's own action rejoins it with no credit for the dormant hours.
	testing.SetRealm(testing.NewUserRealm(o))
	town.Settle(cross(cur), o.String())
	if g := town.GetTavern(o.String()); g.Dormant != 0 || g.GoldCg != before.GoldCg || g.Stock != before.Stock {
		t.Fatalf("rejoin credited dormant hours: %+v", *g)
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// A settle reads each crew villager at most once: at most 3 OwnerOf and 3
// GetVillager calls with a full crew, no GetVillager for a transferred one,
// and none at all for an empty crew or a settle that credits no hours.
func TestCrewReadsPerSettleBounded(cur realm, t *testing.T) {
	o := user("rr-owner")
	q := user("rr-plain")
	x := user("rr-buyer")
	k := user("rr-keeper")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	h := crewClock(cur, 3)
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	villagersReady(cur, t)
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Busy Crew")
	testing.SetRealm(testing.NewUserRealm(q))
	town.CreateTavern(cross(cur), "No Crew")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	ids := []string{mintVillager(cur, t, o, 931), mintVillager(cur, t, o, 932), mintVillager(cur, t, o, 933)}
	testing.SetRealm(testing.NewUserRealm(o))
	for _, id := range ids {
		town.AssignVillager(cross(cur), id)
	}

	reads := func(step string, owner address, wantV, wantO int64) {
		r0, w0 := town.CrewReads()
		town.Settle(cross(cur), owner.String())
		r1, w1 := town.CrewReads()
		if r1-r0 != wantV || w1-w0 != wantO {
			t.Fatalf("%s: %d GetVillager and %d OwnerOf reads, want %d and %d", step, r1-r0, w1-w0, wantV, wantO)
		}
	}
	testing.SetRealm(testing.NewUserRealm(k))
	setHour(h + 24)
	reads("full crew, 24 hours", o, 3, 3)
	reads("same hour again", o, 0, 0)
	reads("no crew, 24 hours", q, 0, 0)
	setHour(h + 200) // a long gap is still one read each
	reads("full crew, capped catch-up", o, 3, 3)

	testing.SetRealm(testing.NewUserRealm(o))
	villagers.TransferFrom(cross(cur), o, x, ids[1])
	testing.SetRealm(testing.NewUserRealm(k))
	setHour(h + 210)
	reads("one transferred", o, 2, 3)

	testing.SetRealm(testing.NewUserRealm(o))
	for _, id := range ids {
		town.UnassignVillager(cross(cur), id)
	}
	testing.SetRealm(testing.NewUserRealm(k))
	setHour(h + 220)
	reads("crew emptied", o, 0, 0)

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// A day off: no regulars while the villager rests, regulars again after.
func TestDayOffNoBonusWhileResting(cur realm, t *testing.T) {
	o := user("rs-owner")
	k := user("rs-keeper")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	h := crewClock(cur, 16)
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	villagersReady(cur, t)
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Resting Inn")
	town.SetPrice(cross(cur), 1200)
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	v := mintVillager(cur, t, o, 941)
	testing.SetRealm(testing.NewUserRealm(o))
	town.AssignVillager(cross(cur), v)
	for i := 0; i < 6; i++ {
		town.BuyRound(cross(cur), v)
	}
	town.DayOff(cross(cur), v) // resting until hour 4 of the next day
	setHour(h + 1)
	town.Settle(cross(cur), o.String())

	testing.SetRealm(testing.NewUserRealm(k))
	setHour(h + 6) // hours 18..22 while resting
	before, after, pv, c := settleBy(cur, o)
	if c.rest[0] != h+town.RestHours || sumOf(expectBonus(c, h+2, h+6)) != 0 {
		t.Fatalf("setup: rest %d, bonus %v", c.rest[0], expectBonus(c, h+2, h+6))
	}
	awake := c
	awake.rest[0] = 0
	would := expectBonus(awake, h+2, h+6)
	if w := expectSettled(t, pv, before, 5, h+6, would); sumOf(would) <= 0 || w.gold == after.GoldCg {
		t.Fatalf("setup: an awake villager would bring nothing (%v)", would)
	}
	checkSettled(t, pv, before, after, 5)

	// The next evening, rested and given a round: regulars again.
	testing.SetRealm(testing.NewUserRealm(o))
	setHour(h + 24)
	town.BuyRound(cross(cur), v)
	testing.SetRealm(testing.NewUserRealm(k))
	setHour(h + 30) // hours 17..22
	before, after, pv, c = settleBy(cur, o)
	bonus := expectBonus(c, h+25, h+30)
	if sumOf(bonus) <= 0 {
		t.Fatalf("setup: no regulars after the rest (%v)", bonus)
	}
	checkSettledBonus(t, pv, before, after, 6, bonus)

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}
