package town_test

import (
	"testing"

	town "gno.land/r/tavern/town"
)

func TestAdminOnly(cur realm, t *testing.T) {
	before := town.GetParams()
	testing.SetRealm(testing.NewUserRealm(user("mallory")))
	abortsContains(t, "admin only", func() { town.SetPaused(cross(cur), true) })
	abortsContains(t, "admin only", func() { town.SetPotBps(cross(cur), 100) })
	abortsContains(t, "admin only", func() { town.SetSecondsPerGameHour(cross(cur), 120) })

	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/other"))
	abortsContains(t, "admin only", func() { town.SetPaused(cross(cur), true) })

	if town.GetParams() != before {
		t.Fatalf("params changed after non-admin aborts: %+v -> %+v", before, town.GetParams())
	}
}

func TestParamBounds(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	before := town.GetParams()

	for _, s := range []int64{5, 9, 3601, 0, -60} {
		abortsContains(t, "seconds per game hour", func() { town.SetSecondsPerGameHour(cross(cur), s) })
	}
	for _, b := range []int64{-1, 10001} {
		abortsContains(t, "pot bps", func() { town.SetPotBps(cross(cur), b) })
	}
	if town.GetParams() != before {
		t.Fatalf("params changed after bound aborts: %+v -> %+v", before, town.GetParams())
	}

	town.SetSecondsPerGameHour(cross(cur), 10)
	if town.GetParams().SecondsPerGameHour != 10 {
		t.Fatalf("SetSecondsPerGameHour(10) not applied")
	}
	town.SetSecondsPerGameHour(cross(cur), 3600)
	if town.GetParams().SecondsPerGameHour != 3600 {
		t.Fatalf("SetSecondsPerGameHour(3600) not applied")
	}
	town.SetPotBps(cross(cur), 0)
	if town.GetParams().PotBps != 0 {
		t.Fatalf("SetPotBps(0) not applied")
	}
	town.SetPotBps(cross(cur), 10000)
	if town.GetParams().PotBps != 10000 {
		t.Fatalf("SetPotBps(10000) not applied")
	}

	// restore defaults for later tests
	town.SetSecondsPerGameHour(cross(cur), 60)
	town.SetPotBps(cross(cur), 7000)
	if town.GetParams() != before {
		t.Fatalf("params not restored: %+v", town.GetParams())
	}
}
