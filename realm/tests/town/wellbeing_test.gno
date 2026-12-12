package town_test

import (
	"chain"
	"testing"
	"time"

	town "gno.land/r/joint/town"
)

// setHoursAfter moves block time to base+h game hours (60 s each).
func setHoursAfter(h int64) {
	base, anchor := town.GameClock()
	_ = base
	ctx := testing.GetContext()
	ctx.Time = time.Unix(anchor+h*60+1, 0)
	testing.SetContext(ctx)
}

func TestWellbeingStartsFull(cur realm, t *testing.T) {
	p := user("well-farm")
	testing.SetRealm(testing.NewUserRealm(p))
	town.CreateFarm(cross(cur), "Well Farm")
	f, r, c, ok := town.GetWellbeing(p.String())
	if !ok || f != 100 || r != 100 || c != 100 {
		t.Fatalf("new farmer wellbeing = %d %d %d ok=%v, want 100 100 100", f, r, c, ok)
	}
	if _, _, _, ok := town.GetWellbeing("g1nobodyhere"); ok {
		t.Fatalf("absent address reported wellbeing")
	}
	q := user("well-pub")
	testing.SetRealm(testing.NewUserRealm(q))
	town.CreateTavern(cross(cur), "Well Inn")
	if f, r, c, ok := town.GetWellbeing(q.String()); !ok || f != 100 || r != 100 || c != 100 {
		t.Fatalf("new pub owner wellbeing = %d %d %d", f, r, c)
	}
}

func TestMealCostsGoldAndIsRefusedWhenNotHungry(cur realm, t *testing.T) {
	p := user("meal-farm")
	testing.SetRealm(testing.NewUserRealm(p))
	town.CreateFarm(cross(cur), "Meal Farm")
	abortsContains(t, "not hungry yet", func() { town.BuyMeal(cross(cur)) })

	// 20 game hours later food has fallen by 60.
	base, anchor := town.GameClock()
	_ = base
	ctx := testing.GetContext()
	ctx.Time = time.Unix(anchor+20*60+30, 0)
	testing.SetContext(ctx)
	hour := town.CurrentGameHour()
	before := town.GetTavern(p.String())
	f0, _, _, _ := town.GetWellbeing(p.String())
	if want := town.WellDecay(100, town.FoodPerHour, hour-before.NeedsHour); f0 != want || f0 > 55 {
		t.Fatalf("food after waiting = %d, want %d (and hungry)", f0, want)
	}
	c0, d0 := town.GoldFlow()
	town.BuyMeal(cross(cur))
	after := town.GetTavern(p.String())
	if after.GoldCg != before.GoldCg-town.MealCostCg {
		t.Fatalf("gold %d -> %d, want -%d", before.GoldCg, after.GoldCg, town.MealCostCg)
	}
	f1, _, _, _ := town.GetWellbeing(p.String())
	if f1 != town.WellGain(f0, town.MealGain) {
		t.Fatalf("food after meal = %d, want %d", f1, town.WellGain(f0, town.MealGain))
	}
	c1, d1 := town.GoldFlow()
	if c1 != c0 || d1 != d0+town.MealCostCg {
		t.Fatalf("gold flow created %d->%d destroyed %d->%d: a meal must only destroy its price", c0, c1, d0, d1)
	}
	// Spending on food is not business profit, so it can never move a season score.
	if after.ProfitTodayCg != before.ProfitTodayCg || after.SeasonProfitCg != before.SeasonProfitCg || after.SeasonScore != before.SeasonScore {
		t.Fatalf("a meal changed profit or score")
	}
}

func TestSleepFreeOnlyWhenTired(cur realm, t *testing.T) {
	p := user("sleep-farm")
	testing.SetRealm(testing.NewUserRealm(p))
	town.CreateFarm(cross(cur), "Sleep Farm")
	abortsContains(t, "not tired yet", func() { town.Sleep(cross(cur)) })

	_, anchor := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(anchor+30*60+30, 0)
	testing.SetContext(ctx)
	_, r0, _, _ := town.GetWellbeing(p.String())
	if r0 >= town.SleepBelow {
		t.Fatalf("rest %d should be below %d after waiting", r0, town.SleepBelow)
	}
	gold := town.GetTavern(p.String()).GoldCg
	town.Sleep(cross(cur))
	_, r1, _, _ := town.GetWellbeing(p.String())
	if r1 != 100 {
		t.Fatalf("rest after sleep = %d, want 100", r1)
	}
	if town.GetTavern(p.String()).GoldCg != gold {
		t.Fatalf("sleeping cost gold")
	}
	abortsContains(t, "not tired yet", func() { town.Sleep(cross(cur)) })
}

func TestDoctorNeedsCareAndGold(cur realm, t *testing.T) {
	p := user("doc-pub")
	testing.SetRealm(testing.NewUserRealm(p))
	town.CreateTavern(cross(cur), "Doc Inn")
	abortsContains(t, "no visit needed", func() { town.SeeDoctor(cross(cur)) })

	_, anchor := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(anchor+70*60+30, 0)
	testing.SetContext(ctx)
	_, _, c0, _ := town.GetWellbeing(p.String())
	if c0 > 40 {
		t.Fatalf("care %d should be low after waiting", c0)
	}
	gold := town.GetTavern(p.String()).GoldCg
	town.SeeDoctor(cross(cur))
	_, _, c1, _ := town.GetWellbeing(p.String())
	if c1 != town.WellGain(c0, town.ClinicGain) {
		t.Fatalf("care after the clinic = %d, want %d", c1, town.WellGain(c0, town.ClinicGain))
	}
	if town.GetTavern(p.String()).GoldCg != gold-town.ClinicCostCg {
		t.Fatalf("clinic did not charge %d", town.ClinicCostCg)
	}
}

func TestWellbeingGuards(cur realm, t *testing.T) {
	// Nobody without a business can use them.
	stranger := user("well-stranger")
	testing.SetRealm(testing.NewUserRealm(stranger))
	abortsContains(t, "no joint for this address", func() { town.BuyMeal(cross(cur)) })

	p := user("guard-farm")
	testing.SetRealm(testing.NewUserRealm(p))
	town.CreateFarm(cross(cur), "Guard Farm")
	_, anchor := town.GameClock()
	ctx := testing.GetContext()
	ctx.Time = time.Unix(anchor+25*60+30, 0)
	testing.SetContext(ctx)
	before := *town.GetTavern(p.String())

	testing.SetOriginSend(chain.NewCoins(chain.NewCoin("ugnot", 1)))
	abortsContains(t, "no coins", func() { town.BuyMeal(cross(cur)) })
	testing.SetOriginSend(chain.NewCoins())

	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/other"))
	abortsContains(t, "user call", func() { town.BuyMeal(cross(cur)) })
	testing.SetRealm(testing.NewUserRealm(p))

	if got := *town.GetTavern(p.String()); got.GoldCg != before.GoldCg || got.Food != before.Food {
		t.Fatalf("a refused call changed the record")
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), true)
	testing.SetRealm(testing.NewUserRealm(p))
	abortsContains(t, "paused", func() { town.BuyMeal(cross(cur)) })
	abortsContains(t, "paused", func() { town.Sleep(cross(cur)) })
	abortsContains(t, "paused", func() { town.SeeDoctor(cross(cur)) })
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPaused(cross(cur), false)
}

func TestMealRefusedWhenBroke(cur realm, t *testing.T) {
	p := user("broke-farm")
	testing.SetRealm(testing.NewUserRealm(p))
	town.CreateFarm(cross(cur), "Broke Farm")
	_, anchor := town.GameClock()
	hours := int64(0)
	for town.GetTavern(p.String()).GoldCg >= town.MealCostCg {
		hours += 20 // hungry again each time
		ctx := testing.GetContext()
		ctx.Time = time.Unix(anchor+hours*60+30, 0)
		testing.SetContext(ctx)
		town.BuyMeal(cross(cur))
	}
	hours += 20
	ctx := testing.GetContext()
	ctx.Time = time.Unix(anchor+hours*60+30, 0)
	testing.SetContext(ctx)
	gold := town.GetTavern(p.String()).GoldCg
	abortsContains(t, "not enough gold", func() { town.BuyMeal(cross(cur)) })
	if town.GetTavern(p.String()).GoldCg != gold {
		t.Fatalf("a refused meal still took gold")
	}
}

func TestWellbeingInTavernJSON(cur realm, t *testing.T) {
	p := user("json-farm")
	testing.SetRealm(testing.NewUserRealm(p))
	town.CreateFarm(cross(cur), "Json Farm")
	out := town.Render("api/tavern/" + p.String())
	for _, want := range []string{`"food":100`, `"rest":100`, `"care":100`} {
		if !contains(out, want) {
			t.Fatalf("tavern json lacks %s: %s", want, out)
		}
	}
}

func contains(s, sub string) bool {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}

func TestWellMath(t *testing.T) {
	if got := town.WellDecay(100, town.FoodPerHour, 10); got != 70 {
		t.Fatalf("food after 10h = %d, want 70", got)
	}
	if got := town.WellDecay(100, town.RestPerHour, 10); got != 80 {
		t.Fatalf("rest after 10h = %d, want 80", got)
	}
	if got := town.WellDecay(100, town.CarePerHour, 10); got != 90 {
		t.Fatalf("care after 10h = %d, want 90", got)
	}
	if got := town.WellDecay(20, town.FoodPerHour, 1000); got != 0 {
		t.Fatalf("floor = %d, want 0", got)
	}
	if got := town.WellDecay(50, town.FoodPerHour, -5); got != 50 {
		t.Fatalf("negative hours = %d, want 50", got)
	}
	if got := town.WellDecay(500, town.FoodPerHour, 0); got != 100 {
		t.Fatalf("out-of-range input = %d, want 100", got)
	}
	if got := town.WellGain(40, town.MealGain); got != 85 {
		t.Fatalf("gain = %d, want 85", got)
	}
	if got := town.WellGain(80, town.MealGain); got != 100 {
		t.Fatalf("gain is capped = %d, want 100", got)
	}
	// One game day of nothing leaves food at 28 (low) and care at 76, so food is the first need to prompt.
	if town.WellDecay(100, town.FoodPerHour, 24) != 28 || town.WellDecay(100, town.CarePerHour, 24) != 76 {
		t.Fatalf("daily decay changed")
	}
	if town.MealCostCg != 300 || town.ClinicCostCg != 900 || town.WellLowBelow != 35 {
		t.Fatalf("prices or threshold changed")
	}
}
