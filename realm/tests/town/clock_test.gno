package town_test

import (
	"testing"
	"time"

	town "gno.land/r/tavern/town"
)

// Clock state (hour base and anchor) persists across tests, so every test
// starts at a time after the current anchor and works with relative hours.
// SetContext and SetRealm are called in the test body (frame-bound overrides).

func TestGameHourFollowsParam(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	base, anchor := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(anchor+7200, 0)
	testing.SetContext(ctx)
	if h := town.CurrentGameHour(); h != base+120 {
		t.Fatalf("hour at 60 s/h = %d, want %d", h, base+120)
	}
	// Changing the speed no longer re-maps elapsed time (it used to give hour 2).
	town.SetSecondsPerGameHour(cross(cur), 3600)
	if h := town.CurrentGameHour(); h != base+120 {
		t.Fatalf("hour right after change to 3600 s/h = %d, want %d", h, base+120)
	}
	ctx.Time = time.Unix(anchor+7200+3600, 0)
	testing.SetContext(ctx)
	if h := town.CurrentGameHour(); h != base+121 {
		t.Fatalf("hour after +3600 s at 3600 s/h = %d, want %d", h, base+121)
	}
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestSpeedChangeKeepsHour(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, anchor := town.GameClock()
	now := anchor + 1000
	ctx := testing.GetContext()
	ctx.Time = time.Unix(now, 0)
	testing.SetContext(ctx)
	n := town.CurrentGameHour()

	town.SetSecondsPerGameHour(cross(cur), 10)
	if h := town.CurrentGameHour(); h != n {
		t.Fatalf("hour after 60->10 = %d, want %d", h, n)
	}
	now += 60
	ctx.Time = time.Unix(now, 0)
	testing.SetContext(ctx)
	if h := town.CurrentGameHour(); h != n+6 {
		t.Fatalf("hour after +60 s at 10 s/h = %d, want %d", h, n+6)
	}

	town.SetSecondsPerGameHour(cross(cur), 120)
	if h := town.CurrentGameHour(); h != n+6 {
		t.Fatalf("hour after 10->120 = %d, want %d", h, n+6)
	}
	now += 240
	ctx.Time = time.Unix(now, 0)
	testing.SetContext(ctx)
	if h := town.CurrentGameHour(); h != n+8 {
		t.Fatalf("hour after +240 s at 120 s/h = %d, want %d", h, n+8)
	}
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestSameSpeedKeepsAnchor(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+500, 0)
	testing.SetContext(ctx)
	base, anchor := town.GameClock()
	h := town.CurrentGameHour()
	town.SetSecondsPerGameHour(cross(cur), town.GetParams().SecondsPerGameHour)
	b2, a2 := town.GameClock()
	if b2 != base || a2 != anchor || town.CurrentGameHour() != h {
		t.Fatalf("same-speed set moved the clock: (%d,%d,h%d) -> (%d,%d,h%d)",
			base, anchor, h, b2, a2, town.CurrentGameHour())
	}
}

func TestSlowerSpeedNeverGoesBack(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	now := a0 + 3599
	ctx := testing.GetContext()
	ctx.Time = time.Unix(now, 0)
	testing.SetContext(ctx)
	prev := town.CurrentGameHour()
	speeds := []int64{3600, 10, 3600, 600, 3600}
	for _, s := range speeds {
		town.SetSecondsPerGameHour(cross(cur), s)
		if h := town.CurrentGameHour(); h < prev {
			t.Fatalf("hour went back %d -> %d at %d s/h", prev, h, s)
		}
		now += 7
		ctx.Time = time.Unix(now, 0)
		testing.SetContext(ctx)
		h := town.CurrentGameHour()
		if h < prev {
			t.Fatalf("hour went back %d -> %d after +7 s at %d s/h", prev, h, s)
		}
		prev = h
	}
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestRejectedSpeedKeepsClock(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	_, a0 := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(a0+900, 0)
	testing.SetContext(ctx)
	base, anchor := town.GameClock()
	h := town.CurrentGameHour()
	abortsContains(t, "seconds per game hour", func() { town.SetSecondsPerGameHour(cross(cur), 9) })
	abortsContains(t, "seconds per game hour", func() { town.SetSecondsPerGameHour(cross(cur), 3601) })

	testing.SetRealm(testing.NewUserRealm(user("clock-mallory")))
	abortsContains(t, "admin only", func() { town.SetSecondsPerGameHour(cross(cur), 120) })

	b2, a2 := town.GameClock()
	if b2 != base || a2 != anchor || town.CurrentGameHour() != h || town.GetParams().SecondsPerGameHour != 60 {
		t.Fatalf("rejected change moved the clock or speed")
	}
}
