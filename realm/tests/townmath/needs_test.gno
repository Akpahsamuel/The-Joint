package townmath_test

import (
	"testing"

	"gno.land/p/tavern/townmath"
)

func eqNeeds(t *testing.T, name string, got, want townmath.Needs) {
	t.Helper()
	if got != want {
		t.Fatalf("%s: got %+v, want %+v", name, got, want)
	}
}

func TestDecay(t *testing.T) {
	flat := townmath.TraitMods{10000, 10000, 10000}
	eqNeeds(t, "4h", townmath.Decay(townmath.Needs{8000, 8000, 8000}, flat, 4), townmath.Needs{6800, 7200, 7600})
	eqNeeds(t, "thirsty trait", townmath.Decay(townmath.Needs{8000, 8000, 8000}, townmath.TraitMods{15000, 10000, 10000}, 4), townmath.Needs{6200, 7200, 7600})
	eqNeeds(t, "floor at 0", townmath.Decay(townmath.Needs{100, 100, 100}, flat, 10), townmath.Needs{0, 0, 0})
	// Safe behavior for open cases.
	eqNeeds(t, "0 hours", townmath.Decay(townmath.Needs{8000, 8000, 8000}, flat, 0), townmath.Needs{8000, 8000, 8000})
	eqNeeds(t, "negative hours", townmath.Decay(townmath.Needs{8000, 8000, 8000}, flat, -5), townmath.Needs{8000, 8000, 8000})
	// 48h cap: thirst 10000 - 300*48 = -4400 -> 0; fun 10000-9600 = 400; energy 10000-4800 = 5200.
	eqNeeds(t, "48h", townmath.Decay(townmath.Needs{10000, 10000, 10000}, flat, 48), townmath.Needs{0, 400, 5200})
	eqNeeds(t, "huge hours capped to 48", townmath.Decay(townmath.Needs{10000, 10000, 10000}, flat, 100000), townmath.Needs{0, 400, 5200})
	eqNeeds(t, "negative mod treated as 0", townmath.Decay(townmath.Needs{8000, 8000, 8000}, townmath.TraitMods{-1, -1, -1}, 4), townmath.Needs{8000, 8000, 8000})
	eqNeeds(t, "above 10000 clamped", townmath.Decay(townmath.Needs{20000, 20000, 20000}, flat, 0), townmath.Needs{10000, 10000, 10000})
	eqNeeds(t, "negative needs clamped", townmath.Decay(townmath.Needs{-5, -5, -5}, flat, 1), townmath.Needs{0, 0, 0})
}

func TestMood(t *testing.T) {
	eq(t, "8000", int64(townmath.Mood(townmath.Needs{8000, 8000, 8000})), townmath.MoodHappy)
	eq(t, "5000", int64(townmath.Mood(townmath.Needs{5000, 5000, 5000})), townmath.MoodOkay)
	eq(t, "low", int64(townmath.Mood(townmath.Needs{1000, 2000, 3000})), townmath.MoodMiserable)
	eq(t, "6200 happy", int64(townmath.Mood(townmath.Needs{6200, 6200, 6200})), townmath.MoodHappy)
	eq(t, "6199 okay", int64(townmath.Mood(townmath.Needs{6199, 6199, 6199})), townmath.MoodOkay)
	eq(t, "4000 okay", int64(townmath.Mood(townmath.Needs{4000, 4000, 4000})), townmath.MoodOkay)
	eq(t, "3999 miserable", int64(townmath.Mood(townmath.Needs{3999, 3999, 3999})), townmath.MoodMiserable)
	// Average, not minimum: (10000+10000+0)/3 = 6666 is happy.
	eq(t, "average", int64(townmath.Mood(townmath.Needs{10000, 10000, 0})), townmath.MoodHappy)
}

func TestBuyRound(t *testing.T) {
	eqNeeds(t, "plain", townmath.BuyRound(townmath.Needs{1000, 2000, 3000}), townmath.Needs{5000, 2000, 3000})
	eqNeeds(t, "cap", townmath.BuyRound(townmath.Needs{9000, 2000, 3000}), townmath.Needs{10000, 2000, 3000})
	eqNeeds(t, "already above", townmath.BuyRound(townmath.Needs{12000, 2000, 3000}), townmath.Needs{10000, 2000, 3000})
}

func TestDayOff(t *testing.T) {
	eqNeeds(t, "plain", townmath.DayOff(townmath.Needs{1000, 2000, 3000}), townmath.Needs{1000, 2000, 8000})
	eqNeeds(t, "cap", townmath.DayOff(townmath.Needs{1000, 2000, 7000}), townmath.Needs{1000, 2000, 10000})
}

func TestRegularBonus(t *testing.T) {
	eq(t, "happy 9 h20", townmath.RegularBonus(townmath.MoodHappy, 9, 20), 2)
	eq(t, "happy 5 h20", townmath.RegularBonus(townmath.MoodHappy, 5, 20), 1)
	eq(t, "okay 5 h20", townmath.RegularBonus(townmath.MoodOkay, 5, 20), 1)
	eq(t, "happy 9 h12", townmath.RegularBonus(townmath.MoodHappy, 9, 12), 0)
	eq(t, "miserable", townmath.RegularBonus(townmath.MoodMiserable, 9, 20), 0)
	eq(t, "loyalty 4", townmath.RegularBonus(townmath.MoodHappy, 4, 20), 0)
	eq(t, "okay 9 h20 no extra", townmath.RegularBonus(townmath.MoodOkay, 9, 20), 1)
	eq(t, "h18 in", townmath.RegularBonus(townmath.MoodHappy, 5, 18), 1)
	eq(t, "h22 in", townmath.RegularBonus(townmath.MoodHappy, 5, 22), 1)
	eq(t, "h17 out", townmath.RegularBonus(townmath.MoodHappy, 9, 17), 0)
	eq(t, "h23 out", townmath.RegularBonus(townmath.MoodHappy, 9, 23), 0)
	eq(t, "hour -1", townmath.RegularBonus(townmath.MoodHappy, 9, -1), 0)
	eq(t, "hour 44", townmath.RegularBonus(townmath.MoodHappy, 9, 44), 0)
	eq(t, "negative loyalty", townmath.RegularBonus(townmath.MoodHappy, -3, 20), 0)
	eq(t, "unknown mood", townmath.RegularBonus(7, 9, 20), 0)
}
