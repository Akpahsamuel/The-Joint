package town_test

import (
	"chain"
	"strconv"
	"testing"

	"gno.land/p/tavern/townmath"
	town "gno.land/r/tavern/town"
	villagers "gno.land/r/tavern/villagers"
)

// Villager crews. This file sorts after the older test files so the pubs it
// creates do not change the towns those tests set up. The town tests share one villagers realm instance whose
// town path must be the town realm's own path, as the villagers realm sees
// it when the town calls it (cur.Previous().PkgPath() of the town). It can
// be set once per instance: villagersReady sets it only when it is still
// empty and otherwise checks the stored path, so every test passes alone and
// in the suite. setns.sh rewrites the path below together with the imports.
const townRealmPath = "gno.land/r/tavern/town"

// villagersReady makes sure the villagers realm answers to the town. The
// test body must have called testing.SetRealm(testing.NewUserRealm(villagers.Admin())).
func villagersReady(cur realm, t *testing.T) {
	t.Helper()
	if villagers.GetTown() == "" {
		villagers.SetTown(cross(cur), townRealmPath)
	}
	if got := villagers.GetTown(); got != townRealmPath {
		t.Fatalf("setup: villagers town is %q, want %q", got, townRealmPath)
	}
}

// mintVillager mints a villager to `to` through the town's admin mint and
// returns its id. The test body must have called
// testing.SetRealm(testing.NewUserRealm(town.Admin())).
func mintVillager(cur realm, t *testing.T, to address, seed uint64) string {
	t.Helper()
	n := villagers.Count()
	town.MintVillager(cross(cur), to, seed)
	if villagers.Count() != n+1 {
		t.Fatalf("setup: mint did not add a villager (%d -> %d)", n, villagers.Count())
	}
	id := strconv.Itoa(villagers.Count())
	if villagers.OwnerOf(id) != to {
		t.Fatalf("setup: villager %s owned by %s, want %s", id, villagers.OwnerOf(id), to)
	}
	return id
}

// sameCrewPub is sameFull plus the crew fields.
func sameCrewPub(a, b *town.Tavern) bool {
	return sameFull(a, b) && a.Crew == b.Crew && a.CrewRestUntil == b.CrewRestUntil &&
		a.Weight == b.Weight && a.Carry == b.Carry
}

// crewClock moves to a fast clock (10 s per game hour) at game hour hod of a
// later day and returns that hour. The test body must be the town admin.
func crewClock(cur realm, hod int64) int64 {
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := nextHourOfDay(town.CurrentGameHour()+1, hod)
	setHour(h)
	return h
}

func TestAdminMintVillager(cur realm, t *testing.T) {
	o := user("cm-owner")
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	villagersReady(cur, t)
	n := villagers.Count()

	testing.SetRealm(testing.NewUserRealm(user("cm-mallory")))
	abortsContains(t, "town: admin only", func() { town.MintVillager(cross(cur), o, 1) })
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/other"))
	abortsContains(t, "town: admin only", func() { town.MintVillager(cross(cur), o, 1) })
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	testing.SetOriginSend(chain.NewCoins(chain.NewCoin("ugnot", 5)))
	abortsContains(t, "town: this function takes no coins", func() { town.MintVillager(cross(cur), o, 1) })
	testing.SetOriginSend(chain.NewCoins())
	town.SetPaused(cross(cur), true)
	abortsContains(t, "town: game is paused", func() { town.MintVillager(cross(cur), o, 1) })
	town.SetPaused(cross(cur), false)
	abortsContains(t, "villagers: invalid address", func() { town.MintVillager(cross(cur), address(""), 1) })
	if villagers.Count() != n {
		t.Fatalf("refused mints changed the count: %d -> %d", n, villagers.Count())
	}

	id := mintVillager(cur, t, o, 777)
	if id != strconv.Itoa(n+1) {
		t.Fatalf("id %s, want %d", id, n+1)
	}
	v := villagers.GetVillager(id)
	if v.Seed != 777 || v.Traits != villagers.RollTraits(777) || v.Job != villagers.RollJob(777) ||
		v.Loyalty != villagers.StartLoyalty || v.NeedsAt != town.CurrentGameHour() {
		t.Fatalf("minted villager %+v (hour %d)", v, town.CurrentGameHour())
	}
	if town.VillagerHome(id) != "" {
		t.Fatalf("a new villager has a home: %q", town.VillagerHome(id))
	}
}

func TestAssignValidation(cur realm, t *testing.T) {
	o := user("ca-owner")
	x := user("ca-other")
	f := user("ca-farmer")
	nobody := user("ca-nobody")
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	villagersReady(cur, t)
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Crew Inn")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Crew Farm")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	var ids [4]string
	for i := 0; i < 4; i++ {
		ids[i] = mintVillager(cur, t, o, uint64(100+i))
	}
	xs := mintVillager(cur, t, x, 200)
	fs := mintVillager(cur, t, f, 201)
	ns := mintVillager(cur, t, nobody, 202)

	before := town.GetTavern(o.String())
	fBefore := town.GetTavern(f.String())
	t0 := townTotals()
	unchanged := func(step string) {
		if !sameCrewPub(before, town.GetTavern(o.String())) || !sameAll(fBefore, town.GetTavern(f.String())) || townTotals() != t0 {
			t.Fatalf("%s: a refused assignment changed state", step)
		}
		for i := 0; i < 4; i++ {
			if town.VillagerHome(ids[i]) != "" {
				t.Fatalf("%s: villager %s got a home", step, ids[i])
			}
		}
		if town.VillagerHome(xs) != "" || town.VillagerHome(fs) != "" || town.VillagerHome(ns) != "" {
			t.Fatalf("%s: a refused assignment registered a villager", step)
		}
	}

	testing.SetRealm(testing.NewUserRealm(o))
	abortsContains(t, "town: not your villager", func() { town.AssignVillager(cross(cur), xs) })
	unchanged("not the owner")
	for _, bad := range []string{"999999999", "abc", "", "01", "0"} {
		abortsContains(t, "villagers: no such villager", func() { town.AssignVillager(cross(cur), bad) })
	}
	unchanged("unknown id")
	testing.SetOriginSend(chain.NewCoins(chain.NewCoin("ugnot", 1)))
	abortsContains(t, "town: this function takes no coins", func() { town.AssignVillager(cross(cur), ids[0]) })
	testing.SetOriginSend(chain.NewCoins())
	unchanged("coins")
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/crewthief"))
	abortsContains(t, "town: must be a direct user call", func() { town.AssignVillager(cross(cur), ids[0]) })
	unchanged("realm caller")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), true)
	testing.SetRealm(testing.NewUserRealm(o))
	abortsContains(t, "town: game is paused", func() { town.AssignVillager(cross(cur), ids[0]) })
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), false)
	unchanged("paused")
	testing.SetRealm(testing.NewUserRealm(f))
	abortsContains(t, "town: pubs only", func() { town.AssignVillager(cross(cur), fs) })
	testing.SetRealm(testing.NewUserRealm(nobody))
	abortsContains(t, "town: no tavern for this address", func() { town.AssignVillager(cross(cur), ns) })
	unchanged("farm and no business")

	// Three fit; the same villager twice and a fourth are refused.
	testing.SetRealm(testing.NewUserRealm(o))
	town.AssignVillager(cross(cur), ids[0])
	abortsContains(t, "town: already in the crew", func() { town.AssignVillager(cross(cur), ids[0]) })
	town.AssignVillager(cross(cur), ids[1])
	town.AssignVillager(cross(cur), ids[2])
	full := town.GetTavern(o.String())
	if full.Crew != [3]string{ids[0], ids[1], ids[2]} || town.CrewOf(o.String()) != full.Crew {
		t.Fatalf("crew = %v, CrewOf = %v", full.Crew, town.CrewOf(o.String()))
	}
	for i := 0; i < 3; i++ {
		if town.VillagerHome(ids[i]) != o.String() {
			t.Fatalf("home of %s = %q", ids[i], town.VillagerHome(ids[i]))
		}
	}
	t1 := townTotals()
	abortsContains(t, "town: crew is full", func() { town.AssignVillager(cross(cur), ids[3]) })
	abortsContains(t, "town: already in the crew", func() { town.AssignVillager(cross(cur), ids[2]) })
	if !sameCrewPub(full, town.GetTavern(o.String())) || townTotals() != t1 || town.VillagerHome(ids[3]) != "" {
		t.Fatalf("a refused assignment to a full crew changed state")
	}
	if town.MaxCrew != 3 || town.CrewOf(nobody.String()) != [3]string{} {
		t.Fatalf("MaxCrew %d, CrewOf(no business) %v", town.MaxCrew, town.CrewOf(nobody.String()))
	}
	if town.VillagerHome("abc") != "" || town.VillagerHome("") != "" || town.VillagerHome("0"+ids[0]) != "" {
		t.Fatalf("VillagerHome of a bad id is not empty")
	}
}

// One pub per villager: a villager follows its owner. After a transfer the
// new owner can take it into their own pub; the old pub's slot (and only
// that slot) is cleared and the registration moves.
func TestAssignOnePubPerVillager(cur realm, t *testing.T) {
	a := user("co-a")
	b := user("co-b")
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	villagersReady(cur, t)
	testing.SetRealm(testing.NewUserRealm(a))
	town.CreateTavern(cross(cur), "Pub A")
	testing.SetRealm(testing.NewUserRealm(b))
	town.CreateTavern(cross(cur), "Pub B")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	v1 := mintVillager(cur, t, a, 301)
	v2 := mintVillager(cur, t, a, 302)
	v3 := mintVillager(cur, t, a, 303)
	testing.SetRealm(testing.NewUserRealm(a))
	town.AssignVillager(cross(cur), v1)
	town.AssignVillager(cross(cur), v2)
	town.AssignVillager(cross(cur), v3)

	// Before the transfer b does not own it.
	testing.SetRealm(testing.NewUserRealm(b))
	bBefore := town.GetTavern(b.String())
	abortsContains(t, "town: not your villager", func() { town.AssignVillager(cross(cur), v2) })
	if !sameCrewPub(bBefore, town.GetTavern(b.String())) || town.VillagerHome(v2) != a.String() {
		t.Fatalf("refused assignment moved the villager")
	}

	// After the transfer the crew of A still lists it (stale) until b takes it.
	testing.SetRealm(testing.NewUserRealm(a))
	villagers.TransferFrom(cross(cur), a, b, v2)
	if town.CrewOf(a.String()) != [3]string{v1, v2, v3} || town.VillagerHome(v2) != a.String() {
		t.Fatalf("a transfer alone changed the crew: %v home %q", town.CrewOf(a.String()), town.VillagerHome(v2))
	}
	aBefore := town.GetTavern(a.String())
	abortsContains(t, "town: not your villager", func() { town.AssignVillager(cross(cur), v2) })
	testing.SetRealm(testing.NewUserRealm(b))
	town.AssignVillager(cross(cur), v2)
	aAfter := town.GetTavern(a.String())
	if aAfter.Crew != [3]string{v1, "", v3} || aAfter.CrewRestUntil != [3]int64{} {
		t.Fatalf("old crew after takeover = %v rest %v, want only the middle slot cleared", aAfter.Crew, aAfter.CrewRestUntil)
	}
	// Only the crew changed in the old pub.
	aAfter.Crew = aBefore.Crew
	if !sameCrewPub(aBefore, aAfter) {
		t.Fatalf("takeover changed the old pub beyond its crew")
	}
	if town.CrewOf(b.String()) != [3]string{v2, "", ""} || town.VillagerHome(v2) != b.String() {
		t.Fatalf("new crew %v home %q", town.CrewOf(b.String()), town.VillagerHome(v2))
	}
	if town.VillagerHome(v1) != a.String() || town.VillagerHome(v3) != a.String() {
		t.Fatalf("takeover moved other villagers")
	}
	// b cannot take a's other villagers.
	abortsContains(t, "town: not your villager", func() { town.AssignVillager(cross(cur), v1) })
	// a can use the freed slot again.
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	v4 := mintVillager(cur, t, a, 304)
	testing.SetRealm(testing.NewUserRealm(a))
	town.AssignVillager(cross(cur), v4)
	if town.CrewOf(a.String()) != [3]string{v1, v4, v3} {
		t.Fatalf("crew after reuse %v", town.CrewOf(a.String()))
	}
}

func TestUnassign(cur realm, t *testing.T) {
	o := user("cu-owner")
	p := user("cu-other")
	q := user("cu-buyer")
	f := user("cu-farm")
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	villagersReady(cur, t)
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Unassign Inn")
	testing.SetRealm(testing.NewUserRealm(p))
	town.CreateTavern(cross(cur), "Other Inn")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Unassign Farm")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	v1 := mintVillager(cur, t, o, 401)
	v2 := mintVillager(cur, t, o, 402)
	v3 := mintVillager(cur, t, o, 403)
	testing.SetRealm(testing.NewUserRealm(o))
	town.AssignVillager(cross(cur), v1)
	town.AssignVillager(cross(cur), v2)

	before := town.GetTavern(o.String())
	t0 := townTotals()
	testing.SetRealm(testing.NewUserRealm(p))
	abortsContains(t, "town: not in the crew", func() { town.UnassignVillager(cross(cur), v1) })
	testing.SetRealm(testing.NewUserRealm(f))
	abortsContains(t, "town: pubs only", func() { town.UnassignVillager(cross(cur), v1) })
	testing.SetRealm(testing.NewUserRealm(q))
	abortsContains(t, "town: no tavern for this address", func() { town.UnassignVillager(cross(cur), v1) })
	testing.SetRealm(testing.NewUserRealm(o))
	abortsContains(t, "town: not in the crew", func() { town.UnassignVillager(cross(cur), v3) })
	abortsContains(t, "town: not in the crew", func() { town.UnassignVillager(cross(cur), "") })
	testing.SetOriginSend(chain.NewCoins(chain.NewCoin("ugnot", 1)))
	abortsContains(t, "town: this function takes no coins", func() { town.UnassignVillager(cross(cur), v1) })
	testing.SetOriginSend(chain.NewCoins())
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/crewthief"))
	abortsContains(t, "town: must be a direct user call", func() { town.UnassignVillager(cross(cur), v1) })
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), true)
	testing.SetRealm(testing.NewUserRealm(o))
	abortsContains(t, "town: game is paused", func() { town.UnassignVillager(cross(cur), v1) })
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), false)
	if !sameCrewPub(before, town.GetTavern(o.String())) || townTotals() != t0 ||
		town.VillagerHome(v1) != o.String() || town.VillagerHome(v2) != o.String() {
		t.Fatalf("a refused unassignment changed state")
	}

	testing.SetRealm(testing.NewUserRealm(o))
	town.UnassignVillager(cross(cur), v1)
	if town.CrewOf(o.String()) != [3]string{"", v2, ""} || town.VillagerHome(v1) != "" || town.VillagerHome(v2) != o.String() {
		t.Fatalf("after unassign: crew %v homes %q %q", town.CrewOf(o.String()), town.VillagerHome(v1), town.VillagerHome(v2))
	}
	abortsContains(t, "town: not in the crew", func() { town.UnassignVillager(cross(cur), v1) })
	// The freed slot is the first free one again.
	town.AssignVillager(cross(cur), v3)
	if town.CrewOf(o.String()) != [3]string{v3, v2, ""} {
		t.Fatalf("crew after reassign %v", town.CrewOf(o.String()))
	}
	// A transferred (stale) villager can still be unassigned by the old pub.
	villagers.TransferFrom(cross(cur), o, q, v2)
	town.UnassignVillager(cross(cur), v2)
	if town.CrewOf(o.String()) != [3]string{v3, "", ""} || town.VillagerHome(v2) != "" {
		t.Fatalf("stale unassign: crew %v home %q", town.CrewOf(o.String()), town.VillagerHome(v2))
	}
	if townTotals() != t0 {
		t.Fatalf("crew changes moved the town totals")
	}
}

func TestBuyRound(cur realm, t *testing.T) {
	o := user("cb-owner")
	x := user("cb-other")
	f := user("cb-farm")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	h := crewClock(cur, 8)
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	villagersReady(cur, t)
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Round Inn")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Round Farm")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	v := mintVillager(cur, t, o, 501)
	spare := mintVillager(cur, t, o, 502)
	gone := mintVillager(cur, t, o, 503)
	fv := mintVillager(cur, t, f, 504)
	testing.SetRealm(testing.NewUserRealm(o))
	town.AssignVillager(cross(cur), v)
	town.AssignVillager(cross(cur), gone)
	villagers.TransferFrom(cross(cur), o, x, gone)

	// Ten hours later: the round settles the pub, then decays and buys.
	setHour(h + 10)
	town.Settle(cross(cur), o.String())
	v0 := villagers.GetVillager(v)
	before := town.GetTavern(o.String())
	c0, d0 := town.GoldFlow()
	checkGold(t, "before rounds")
	town.BuyRound(cross(cur), v)
	v1 := villagers.GetVillager(v)
	want := townmath.BuyRound(townmath.Decay(v0.Needs, villagers.CombinedMods(v0.Traits), h+10-v0.NeedsAt))
	if v1.Needs != want || v1.Loyalty != v0.Loyalty+1 || v1.NeedsAt != h+10 {
		t.Fatalf("after round %+v, want needs %+v loyalty %d at %d", v1, want, v0.Loyalty+1, h+10)
	}
	decayed := townmath.Decay(v0.Needs, villagers.CombinedMods(v0.Traits), h+10-v0.NeedsAt)
	if decayed.Thirst+4000 > 10000 || v1.Needs.Thirst != decayed.Thirst+4000 || decayed.Thirst == v0.Needs.Thirst {
		t.Fatalf("thirst %d, want decayed %d + 4000 (from %d)", v1.Needs.Thirst, decayed.Thirst, v0.Needs.Thirst)
	}
	after := town.GetTavern(o.String())
	c1, d1 := town.GoldFlow()
	if after.GoldCg != before.GoldCg-600 || d1 != d0+600 || c1 != c0 ||
		after.ProfitTodayCg != before.ProfitTodayCg-600 || after.SeasonProfitCg != before.SeasonProfitCg-600 {
		t.Fatalf("round gold: %d -> %d, destroyed %d -> %d, created %d -> %d", before.GoldCg, after.GoldCg, d0, d1, c0, c1)
	}
	if townmath.RoundCostCg != 600 {
		t.Fatalf("RoundCostCg %d", townmath.RoundCostCg)
	}
	checkGold(t, "after a round")

	// Refusals change nothing.
	refused := func(step string) {
		if !sameCrewPub(after, town.GetTavern(o.String())) {
			t.Fatalf("%s changed the pub", step)
		}
		if c, d := town.GoldFlow(); c != c1 || d != d1 {
			t.Fatalf("%s moved the gold flow", step)
		}
		if !sameVillagerRec(v1, villagers.GetVillager(v)) {
			t.Fatalf("%s changed the villager", step)
		}
	}
	abortsContains(t, "town: not in the crew", func() { town.BuyRound(cross(cur), spare) })
	abortsContains(t, "town: not your villager", func() { town.BuyRound(cross(cur), gone) })
	abortsContains(t, "town: not in the crew", func() { town.BuyRound(cross(cur), "999999999") })
	testing.SetOriginSend(chain.NewCoins(chain.NewCoin("ugnot", 1)))
	abortsContains(t, "town: this function takes no coins", func() { town.BuyRound(cross(cur), v) })
	testing.SetOriginSend(chain.NewCoins())
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/crewthief"))
	abortsContains(t, "town: must be a direct user call", func() { town.BuyRound(cross(cur), v) })
	testing.SetRealm(testing.NewUserRealm(f))
	abortsContains(t, "town: pubs only", func() { town.BuyRound(cross(cur), fv) })
	testing.SetRealm(testing.NewUserRealm(x))
	abortsContains(t, "town: no tavern for this address", func() { town.BuyRound(cross(cur), gone) })
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), true)
	testing.SetRealm(testing.NewUserRealm(o))
	abortsContains(t, "town: game is paused", func() { town.BuyRound(cross(cur), v) })
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), false)
	refused("refused rounds")

	// Spend down to under one round in the same hour, then a round is refused.
	testing.SetRealm(testing.NewUserRealm(o))
	for i := 0; i < 100 && town.GetTavern(o.String()).GoldCg >= 600; i++ {
		town.BuyRound(cross(cur), v)
	}
	poor := town.GetTavern(o.String())
	if poor.GoldCg >= 600 {
		t.Fatalf("setup: still %d gold", poor.GoldCg)
	}
	vp := villagers.GetVillager(v)
	if vp.Loyalty != villagers.MaxLoyalty {
		t.Fatalf("loyalty after many rounds %d", vp.Loyalty)
	}
	_, dp := town.GoldFlow()
	abortsContains(t, "town: not enough gold", func() { town.BuyRound(cross(cur), v) })
	if !sameCrewPub(poor, town.GetTavern(o.String())) || !sameVillagerRec(vp, villagers.GetVillager(v)) {
		t.Fatalf("a round without gold changed state")
	}
	if _, d := town.GoldFlow(); d != dp {
		t.Fatalf("a round without gold moved the gold flow")
	}
	checkGold(t, "after spending")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// sameVillagerRec compares two villager records field by field.
func sameVillagerRec(a, b villagers.Villager) bool {
	return a.ID == b.ID && a.Seed == b.Seed && a.Job == b.Job && a.Loyalty == b.Loyalty &&
		a.Traits == b.Traits && a.Needs == b.Needs && a.NeedsAt == b.NeedsAt
}

func TestDayOffRests(cur realm, t *testing.T) {
	o := user("cd-owner")
	x := user("cd-other")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	h := crewClock(cur, 2)
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	villagersReady(cur, t)
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Rest Inn")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	v := mintVillager(cur, t, o, 601)
	spare := mintVillager(cur, t, o, 602)
	gone := mintVillager(cur, t, o, 603)
	testing.SetRealm(testing.NewUserRealm(o))
	town.AssignVillager(cross(cur), v)
	town.AssignVillager(cross(cur), gone)
	villagers.TransferFrom(cross(cur), o, x, gone)

	setHour(h + 30)
	town.Settle(cross(cur), o.String())
	v0 := villagers.GetVillager(v)
	before := town.GetTavern(o.String())
	c0, d0 := town.GoldFlow()
	town.DayOff(cross(cur), v)
	v1 := villagers.GetVillager(v)
	want := townmath.DayOff(townmath.Decay(v0.Needs, villagers.CombinedMods(v0.Traits), 30))
	if v1.Needs != want || v1.Loyalty != v0.Loyalty || v1.NeedsAt != h+30 {
		t.Fatalf("after day off %+v, want needs %+v at %d", v1, want, h+30)
	}
	if de := townmath.Decay(v0.Needs, villagers.CombinedMods(v0.Traits), 30).Energy; de+5000 > 10000 || v1.Needs.Energy != de+5000 || de == v0.Needs.Energy {
		t.Fatalf("energy %d, want decayed %d + 5000 (from %d)", v1.Needs.Energy, de, v0.Needs.Energy)
	}
	after := town.GetTavern(o.String())
	if after.CrewRestUntil != [3]int64{h + 30 + town.RestHours, 0, 0} || town.RestHours != 12 {
		t.Fatalf("rest until %v, want %d", after.CrewRestUntil, h+42)
	}
	if c, d := town.GoldFlow(); after.GoldCg != before.GoldCg || c != c0 || d != d0 || townmath.DayOffCostCg != 0 {
		t.Fatalf("a day off moved gold: %d -> %d", before.GoldCg, after.GoldCg)
	}

	// Resting: refused until RestHours have passed.
	setHour(h + 41)
	town.Settle(cross(cur), o.String())
	resting := town.GetTavern(o.String())
	vr := villagers.GetVillager(v)
	abortsContains(t, "town: already resting", func() { town.DayOff(cross(cur), v) })
	abortsContains(t, "town: not in the crew", func() { town.DayOff(cross(cur), spare) })
	abortsContains(t, "town: not your villager", func() { town.DayOff(cross(cur), gone) })
	testing.SetOriginSend(chain.NewCoins(chain.NewCoin("ugnot", 1)))
	abortsContains(t, "town: this function takes no coins", func() { town.DayOff(cross(cur), v) })
	testing.SetOriginSend(chain.NewCoins())
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), true)
	testing.SetRealm(testing.NewUserRealm(o))
	abortsContains(t, "town: game is paused", func() { town.DayOff(cross(cur), v) })
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), false)
	if !sameCrewPub(resting, town.GetTavern(o.String())) || !sameVillagerRec(vr, villagers.GetVillager(v)) {
		t.Fatalf("a refused day off changed state")
	}
	testing.SetRealm(testing.NewUserRealm(o))
	setHour(h + 42)
	town.DayOff(cross(cur), v)
	if got := town.GetTavern(o.String()).CrewRestUntil; got != [3]int64{h + 54, 0, 0} {
		t.Fatalf("second day off: rest until %v", got)
	}
	// Unassigning clears the rest; a new assignment starts awake.
	town.UnassignVillager(cross(cur), v)
	town.AssignVillager(cross(cur), v)
	if g := town.GetTavern(o.String()); g.CrewRestUntil != [3]int64{} || g.Crew[0] != v {
		t.Fatalf("reassigned: crew %v rest %v", g.Crew, g.CrewRestUntil)
	}
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestGoldConservationWithCrew(cur realm, t *testing.T) {
	checkGold(t, "start")
	o := user("cg-owner")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	h := crewClock(cur, 18)
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	villagersReady(cur, t)
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Gold Crew")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	v := mintVillager(cur, t, o, 701)
	w := mintVillager(cur, t, o, 702)
	checkGold(t, "mints")
	testing.SetRealm(testing.NewUserRealm(o))
	town.AssignVillager(cross(cur), v)
	town.AssignVillager(cross(cur), w)
	checkGold(t, "assign")
	for i := 0; i < 6; i++ {
		town.BuyRound(cross(cur), v)
		town.BuyRound(cross(cur), w)
	}
	checkGold(t, "rounds")
	setHour(h + 3)
	town.BuyRound(cross(cur), v) // settles three hours first
	checkGold(t, "round with a settle")
	town.DayOff(cross(cur), w)
	setHour(h + 30)
	town.Settle(cross(cur), o.String())
	checkGold(t, "settle with crew")
	town.UnassignVillager(cross(cur), w)
	checkGold(t, "unassign")
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

// Crew changes never touch the town totals: a crew is not part of a pub's
// weight. Recounts still match.
func TestCrewAndRecountUnaffected(cur realm, t *testing.T) {
	o := user("cr-owner")
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	villagersReady(cur, t)
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Recount Crew")
	town.Settle(cross(cur), o.String())
	t0 := townTotals()
	b0 := town.BusinessCount()
	checkRecount(t)
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	v := mintVillager(cur, t, o, 801)
	w := mintVillager(cur, t, o, 802)
	if townTotals() != t0 || town.BusinessCount() != b0 {
		t.Fatalf("a mint changed the town")
	}
	testing.SetRealm(testing.NewUserRealm(o))
	w0 := town.GetTavern(o.String()).Weight
	town.AssignVillager(cross(cur), v)
	town.AssignVillager(cross(cur), w)
	town.BuyRound(cross(cur), v)
	town.DayOff(cross(cur), w)
	if townTotals() != t0 || town.GetTavern(o.String()).Weight != w0 {
		t.Fatalf("crew actions changed the totals: %+v -> %+v", t0, townTotals())
	}
	checkRecount(t)
	town.UnassignVillager(cross(cur), v)
	town.UnassignVillager(cross(cur), w)
	if townTotals() != t0 || town.BusinessCount() != b0 {
		t.Fatalf("unassign changed the totals")
	}
	checkRecount(t)
}
