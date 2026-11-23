package town_test

import (
	"chain"
	"strings"
	"testing"
	"time"

	town "gno.land/r/tavern/town"
)

func TestDefaults(cur realm, t *testing.T) {
	p := town.GetParams()
	if p.SecondsPerGameHour != 60 || p.PotBps != 7000 || p.StartGoldCg != 24000 || p.Paused {
		t.Fatalf("default params = %+v", p)
	}
	if town.Admin() == "" {
		t.Fatalf("admin is empty")
	}
	if town.CurrentGameHour() < 0 {
		t.Fatalf("negative hour %d", town.CurrentGameHour())
	}
	if town.GetTavern("g1nobodyhere") != nil {
		t.Fatalf("absent tavern is not nil")
	}
}

func TestCreateTavernOK(cur realm, t *testing.T) {
	// 2 game hours and 59 s after the clock anchor at 60 s per hour -> base + 2.
	// (Clock state persists across tests, so work relative to the anchor.)
	base, anchor := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(anchor+179, 0)
	testing.SetContext(ctx)
	if h := town.CurrentGameHour(); h != base+2 {
		t.Fatalf("CurrentGameHour = %d, want %d", h, base+2)
	}

	before := town.TavernCount()
	alice := user("ok-alice")
	testing.SetRealm(testing.NewUserRealm(alice))
	town.CreateTavern(cross(cur), "The Rusty Mug")

	got := town.GetTavern(alice.String())
	if got == nil {
		t.Fatalf("tavern not stored")
	}
	// A test realm cannot allocate a town.Tavern, so compare field by field.
	if got.Owner != alice || got.Name != "The Rusty Mug" || got.GoldCg != 24000 ||
		got.Stock != 18 || got.PriceCg != 600 || got.Rep != 360 || got.Seats != 5 ||
		got.Inv != [4]int64{} || got.HasBarmaid || got.HasNeon || got.LastHour != base+2 ||
		got.ProfitTodayCg != 0 || got.SeasonProfitCg != 0 || got.SeasonScore != 0 ||
		got.LastTaxDay != 0 {
		t.Fatalf("tavern = %+v", *got)
	}
	if town.TavernCount() != before+1 {
		t.Fatalf("count = %d, want %d", town.TavernCount(), before+1)
	}
}

func TestCreateTavernNameEdges(cur realm, t *testing.T) {
	a := user("edge-three")
	testing.SetRealm(testing.NewUserRealm(a))
	town.CreateTavern(cross(cur), "Inn")
	if town.GetTavern(a.String()).Name != "Inn" {
		t.Fatalf("3-byte name not stored")
	}
	b := user("edge-twentyfour")
	testing.SetRealm(testing.NewUserRealm(b))
	n24 := strings.Repeat("x", 24)
	town.CreateTavern(cross(cur), n24)
	if town.GetTavern(b.String()).Name != n24 {
		t.Fatalf("24-byte name not stored")
	}
}

func TestCreateTavernTwice(cur realm, t *testing.T) {
	bob := user("twice-bob")
	testing.SetRealm(testing.NewUserRealm(bob))
	town.CreateTavern(cross(cur), "First Inn")
	before := town.GetTavern(bob.String())
	count := town.TavernCount()

	abortsContains(t, "already has a tavern", func() { town.CreateTavern(cross(cur), "Second Inn") })

	after := town.GetTavern(bob.String())
	if !sameTavern(before, after) || town.TavernCount() != count {
		t.Fatalf("state changed after abort: %+v -> %+v", *before, *after)
	}
}

func TestCreateTavernBadName(cur realm, t *testing.T) {
	carol := user("badname-carol")
	testing.SetRealm(testing.NewUserRealm(carol))
	count := town.TavernCount()
	bad := []string{"", "ab", strings.Repeat("y", 25), "bad\nname", "tab\there"}
	for _, n := range bad {
		abortsContains(t, "name must be", func() { town.CreateTavern(cross(cur), n) })
	}
	if town.GetTavern(carol.String()) != nil || town.TavernCount() != count {
		t.Fatalf("state changed after bad-name aborts")
	}
}

func TestCreateTavernFromRealmAborts(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/other"))
	count := town.TavernCount()
	abortsContains(t, "user call", func() { town.CreateTavern(cross(cur), "Proxy Inn") })
	if town.TavernCount() != count {
		t.Fatalf("state changed after realm-caller abort")
	}
	if town.GetTavern(chain.PackageAddress("gno.land/r/dev/other").String()) != nil {
		t.Fatalf("realm caller got a tavern")
	}
}

func TestCreateTavernRejectsCoins(cur realm, t *testing.T) {
	dave := user("coins-dave")
	testing.SetRealm(testing.NewUserRealm(dave))
	testing.SetOriginSend(chain.NewCoins(chain.NewCoin("ugnot", 1000000)))
	abortsContains(t, "no coins", func() { town.CreateTavern(cross(cur), "Paid Inn") })
	testing.SetOriginSend(chain.NewCoins())
	if town.GetTavern(dave.String()) != nil {
		t.Fatalf("state changed after coins abort")
	}
}

func TestGetTavernReturnsCopy(cur realm, t *testing.T) {
	erin := user("copy-erin")
	testing.SetRealm(testing.NewUserRealm(erin))
	town.CreateTavern(cross(cur), "Copy Cat")
	c := town.GetTavern(erin.String())
	c.GoldCg = 999999999
	c.Name = "Hacked"
	c.Inv[0] = 77
	again := town.GetTavern(erin.String())
	if again.GoldCg != 24000 || again.Name != "Copy Cat" || again.Inv[0] != 0 {
		t.Fatalf("GetTavern leaked a pointer into state: %+v", *again)
	}
}

func TestPausedRejects(cur realm, t *testing.T) {
	frank := user("paused-frank")
	testing.SetRealm(testing.NewUserRealm(frank))
	town.CreateTavern(cross(cur), "Before Pause")
	count := town.TavernCount()

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), true)
	if !town.GetParams().Paused {
		t.Fatalf("not paused")
	}

	gina := user("paused-gina")
	testing.SetRealm(testing.NewUserRealm(gina))
	abortsContains(t, "paused", func() { town.CreateTavern(cross(cur), "During Pause") })
	if town.GetTavern(gina.String()) != nil || town.TavernCount() != count {
		t.Fatalf("state changed while paused")
	}
	// reads still work
	if town.GetTavern(frank.String()) == nil || town.CurrentGameHour() < 0 {
		t.Fatalf("reads failed while paused")
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), false)
	testing.SetRealm(testing.NewUserRealm(user("paused-gina")))
	town.CreateTavern(cross(cur), "After Pause")
	if town.GetTavern(gina.String()) == nil {
		t.Fatalf("create failed after unpause")
	}
}
