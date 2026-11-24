package villagers_test

import (
	"testing"

	"gno.land/p/tavern/townmath"
	villagers "gno.land/r/tavern/villagers"
)

// This file sorts first among the test files, so TestRestrictedOnlyTown runs
// before any other test sets the town: it is the only test that needs the
// town unset (realm state carries over between tests).

// The restricted functions answer only to the realm whose path is the stored
// town path: never a user, never another realm, never anyone before SetTown.
func TestRestrictedOnlyTown(cur realm, t *testing.T) {
	if got := villagers.GetTown(); got != "" {
		t.Fatalf("setup: town already set to %q; this test must run before any SetTown", got)
	}
	alice := user("vr-alice")
	count0 := villagers.Count()

	// No town set: everyone is refused, even the future town path.
	testing.SetRealm(testing.NewUserRealm(alice))
	abortsContains(t, "villagers: town only", func() { villagers.MintFor(cross(cur), alice, 1, 10) })
	abortsContains(t, "villagers: town only", func() { villagers.ApplyRound(cross(cur), "1", 10) })
	abortsContains(t, "villagers: town only", func() { villagers.ApplyDayOff(cross(cur), "1", 10) })
	testing.SetRealm(testing.NewCodeRealm(fakeTown))
	abortsContains(t, "villagers: town only", func() { villagers.MintFor(cross(cur), alice, 1, 10) })
	abortsContains(t, "villagers: town only", func() { villagers.ApplyRound(cross(cur), "1", 10) })
	abortsContains(t, "villagers: town only", func() { villagers.ApplyDayOff(cross(cur), "1", 10) })
	if villagers.Count() != count0 {
		t.Fatalf("count changed with no town set: %d -> %d", count0, villagers.Count())
	}

	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	villagers.SetTown(cross(cur), fakeTown)
	if villagers.GetTown() != fakeTown {
		t.Fatalf("GetTown = %q after SetTown", villagers.GetTown())
	}

	testing.SetRealm(testing.NewCodeRealm(fakeTown))
	id := villagers.MintFor(cross(cur), alice, 42, 10)
	if villagers.Count() != count0+1 {
		t.Fatalf("town mint: count %d, want %d", villagers.Count(), count0+1)
	}
	before := villagers.GetVillager(id)

	// A user (even the owner or the admin) and other realms are refused.
	for _, who := range []address{alice, villagers.Admin()} {
		testing.SetRealm(testing.NewUserRealm(who))
		abortsContains(t, "villagers: town only", func() { villagers.MintFor(cross(cur), alice, 2, 10) })
		abortsContains(t, "villagers: town only", func() { villagers.ApplyRound(cross(cur), id, 11) })
		abortsContains(t, "villagers: town only", func() { villagers.ApplyDayOff(cross(cur), id, 11) })
	}
	for _, path := range []string{"gno.land/r/dev/other", fakeTown + "2", "gno.land/r/dev/fakehal"} {
		testing.SetRealm(testing.NewCodeRealm(path))
		abortsContains(t, "villagers: town only", func() { villagers.MintFor(cross(cur), alice, 2, 10) })
		abortsContains(t, "villagers: town only", func() { villagers.ApplyRound(cross(cur), id, 11) })
		abortsContains(t, "villagers: town only", func() { villagers.ApplyDayOff(cross(cur), id, 11) })
	}
	if villagers.Count() != count0+1 {
		t.Fatalf("refused calls changed the count: %d", villagers.Count())
	}
	if after := villagers.GetVillager(id); !sameVillager(before, after) {
		t.Fatalf("refused calls changed the villager: %s -> %s", showVillager(before), showVillager(after))
	}

	// The town's calls work.
	testing.SetRealm(testing.NewCodeRealm(fakeTown))
	villagers.ApplyRound(cross(cur), id, 12)
	if v := villagers.GetVillager(id); v.Loyalty != before.Loyalty+1 || v.NeedsAt != 12 {
		t.Fatalf("town ApplyRound not applied: %s", showVillager(v))
	}
	villagers.ApplyDayOff(cross(cur), id, 14)
	if v := villagers.GetVillager(id); v.NeedsAt != 14 {
		t.Fatalf("town ApplyDayOff not applied: %s", showVillager(v))
	}
}

// ApplyRound decays the needs to hoursNow first, then buys the round
// (+4000 thirst, capped), then raises loyalty by one up to 10.
func TestApplyRound(cur realm, t *testing.T) {
	owner := user("vr-round")
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	townReady(cur, t)
	testing.SetRealm(testing.NewCodeRealm(fakeTown))
	id := villagers.MintFor(cross(cur), owner, 7, 100)
	v0 := villagers.GetVillager(id)
	mods := villagers.CombinedMods(v0.Traits)

	villagers.ApplyRound(cross(cur), id, 104)
	v1 := villagers.GetVillager(id)
	want := townmath.BuyRound(townmath.Decay(v0.Needs, mods, 4))
	if v1.Needs != want || v1.Loyalty != v0.Loyalty+1 || v1.NeedsAt != 104 {
		t.Fatalf("after round = %s, want needs %+v loyalty %d at 104", showVillager(v1), want, v0.Loyalty+1)
	}
	// Decay must come first: the other order gives a different result here.
	if wrong := townmath.Decay(townmath.BuyRound(v0.Needs), mods, 4); wrong == want {
		t.Fatalf("setup: decay order does not matter for these needs %+v", v0.Needs)
	}
	if v1.Needs.Thirst > 10000 {
		t.Fatalf("thirst above cap: %d", v1.Needs.Thirst)
	}
	if v1.ID != v0.ID || v1.Seed != v0.Seed || v1.Job != v0.Job || v1.Traits != v0.Traits {
		t.Fatalf("round changed identity fields: %s -> %s", showVillager(v0), showVillager(v1))
	}

	// An earlier hour counts as 0 elapsed hours and never moves NeedsAt back.
	villagers.ApplyRound(cross(cur), id, 90)
	v2 := villagers.GetVillager(id)
	if v2.Needs != townmath.BuyRound(v1.Needs) || v2.NeedsAt != 104 {
		t.Fatalf("round at an earlier hour = %s, want needs %+v at 104", showVillager(v2), townmath.BuyRound(v1.Needs))
	}

	// Loyalty rises by one per round up to 10 and never above.
	prev := v2
	for i := 0; i < 10; i++ {
		villagers.ApplyRound(cross(cur), id, 104)
		v := villagers.GetVillager(id)
		wantLoy := prev.Loyalty + 1
		if wantLoy > 10 {
			wantLoy = 10
		}
		if v.Loyalty != wantLoy {
			t.Fatalf("round %d: loyalty %d, want %d", i, v.Loyalty, wantLoy)
		}
		if v.Needs.Thirst != 10000 {
			t.Fatalf("round %d: same-hour rounds must cap thirst at 10000, got %d", i, v.Needs.Thirst)
		}
		prev = v
	}
	if prev.Loyalty != 10 {
		t.Fatalf("loyalty after many rounds = %d, want 10", prev.Loyalty)
	}

	// A long gap decays by at most the 48-hour cap, like townmath.Decay.
	villagers.ApplyRound(cross(cur), id, 104+500)
	v3 := villagers.GetVillager(id)
	if want := townmath.BuyRound(townmath.Decay(prev.Needs, mods, 500)); v3.Needs != want || v3.NeedsAt != 604 {
		t.Fatalf("round after 500 h = %s, want %+v at 604", showVillager(v3), want)
	}
}

// ApplyDayOff decays first, then +5000 energy (capped); loyalty unchanged.
func TestApplyDayOff(cur realm, t *testing.T) {
	owner := user("vr-dayoff")
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	townReady(cur, t)
	testing.SetRealm(testing.NewCodeRealm(fakeTown))
	id := villagers.MintFor(cross(cur), owner, 99, 200)
	v0 := villagers.GetVillager(id)
	mods := villagers.CombinedMods(v0.Traits)

	villagers.ApplyDayOff(cross(cur), id, 230)
	v1 := villagers.GetVillager(id)
	want := townmath.DayOff(townmath.Decay(v0.Needs, mods, 30))
	if v1.Needs != want || v1.Loyalty != v0.Loyalty || v1.NeedsAt != 230 {
		t.Fatalf("after day off = %s, want needs %+v loyalty %d at 230", showVillager(v1), want, v0.Loyalty)
	}
	if wrong := townmath.Decay(townmath.DayOff(v0.Needs), mods, 30); wrong == want {
		t.Fatalf("setup: decay order does not matter for these needs %+v", v0.Needs)
	}

	// Same hour again: energy caps at 10000, nothing else moves.
	villagers.ApplyDayOff(cross(cur), id, 230)
	villagers.ApplyDayOff(cross(cur), id, 230)
	v2 := villagers.GetVillager(id)
	if v2.Needs.Energy != 10000 || v2.Needs.Thirst != v1.Needs.Thirst || v2.Needs.Fun != v1.Needs.Fun {
		t.Fatalf("repeat day off = %s", showVillager(v2))
	}

	// An earlier hour counts as 0 elapsed hours.
	villagers.ApplyDayOff(cross(cur), id, 100)
	if v3 := villagers.GetVillager(id); v3.Needs != v2.Needs || v3.NeedsAt != 230 {
		t.Fatalf("day off at an earlier hour = %s", showVillager(v3))
	}
}
