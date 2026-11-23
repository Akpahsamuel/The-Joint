package townmath

import "testing"

func eqNeeds(t *testing.T, name string, got, want Needs) {
	t.Helper()
	if got != want {
		t.Fatalf("%s: got %+v, want %+v", name, got, want)
	}
}

func TestDecay(t *testing.T) {
	flat := TraitMods{10000, 10000, 10000}
	eqNeeds(t, "4h", Decay(Needs{8000, 8000, 8000}, flat, 4), Needs{6800, 7200, 7600})
	eqNeeds(t, "thirsty trait", Decay(Needs{8000, 8000, 8000}, TraitMods{15000, 10000, 10000}, 4), Needs{6200, 7200, 7600})
	eqNeeds(t, "floor at 0", Decay(Needs{100, 100, 100}, flat, 10), Needs{0, 0, 0})
	// Safe behavior for open cases.
	eqNeeds(t, "0 hours", Decay(Needs{8000, 8000, 8000}, flat, 0), Needs{8000, 8000, 8000})
	eqNeeds(t, "negative hours", Decay(Needs{8000, 8000, 8000}, flat, -5), Needs{8000, 8000, 8000})
	// 48h cap: thirst 10000 - 300*48 = -4400 -> 0; fun 10000-9600 = 400; energy 10000-4800 = 5200.
	eqNeeds(t, "48h", Decay(Needs{10000, 10000, 10000}, flat, 48), Needs{0, 400, 5200})
	eqNeeds(t, "huge hours capped to 48", Decay(Needs{10000, 10000, 10000}, flat, 100000), Needs{0, 400, 5200})
	eqNeeds(t, "negative mod treated as 0", Decay(Needs{8000, 8000, 8000}, TraitMods{-1, -1, -1}, 4), Needs{8000, 8000, 8000})
	eqNeeds(t, "above 10000 clamped", Decay(Needs{20000, 20000, 20000}, flat, 0), Needs{10000, 10000, 10000})
	eqNeeds(t, "negative needs clamped", Decay(Needs{-5, -5, -5}, flat, 1), Needs{0, 0, 0})
}

func TestMood(t *testing.T) {
	eq(t, "8000", int64(Mood(Needs{8000, 8000, 8000})), MoodHappy)
	eq(t, "5000", int64(Mood(Needs{5000, 5000, 5000})), MoodOkay)
	eq(t, "low", int64(Mood(Needs{1000, 2000, 3000})), MoodMiserable)
	eq(t, "6200 happy", int64(Mood(Needs{6200, 6200, 6200})), MoodHappy)
	eq(t, "6199 okay", int64(Mood(Needs{6199, 6199, 6199})), MoodOkay)
	eq(t, "4000 okay", int64(Mood(Needs{4000, 4000, 4000})), MoodOkay)
	eq(t, "3999 miserable", int64(Mood(Needs{3999, 3999, 3999})), MoodMiserable)
	// Average, not minimum: (10000+10000+0)/3 = 6666 is happy.
	eq(t, "average", int64(Mood(Needs{10000, 10000, 0})), MoodHappy)
}

func TestBuyRound(t *testing.T) {
	eqNeeds(t, "plain", BuyRound(Needs{1000, 2000, 3000}), Needs{5000, 2000, 3000})
	eqNeeds(t, "cap", BuyRound(Needs{9000, 2000, 3000}), Needs{10000, 2000, 3000})
	eqNeeds(t, "already above", BuyRound(Needs{12000, 2000, 3000}), Needs{10000, 2000, 3000})
}

func TestDayOff(t *testing.T) {
	eqNeeds(t, "plain", DayOff(Needs{1000, 2000, 3000}), Needs{1000, 2000, 8000})
	eqNeeds(t, "cap", DayOff(Needs{1000, 2000, 7000}), Needs{1000, 2000, 10000})
}

func TestRegularBonus(t *testing.T) {
	eq(t, "happy 9 h20", RegularBonus(MoodHappy, 9, 20), 2)
	eq(t, "happy 5 h20", RegularBonus(MoodHappy, 5, 20), 1)
	eq(t, "okay 5 h20", RegularBonus(MoodOkay, 5, 20), 1)
	eq(t, "happy 9 h12", RegularBonus(MoodHappy, 9, 12), 0)
	eq(t, "miserable", RegularBonus(MoodMiserable, 9, 20), 0)
	eq(t, "loyalty 4", RegularBonus(MoodHappy, 4, 20), 0)
	eq(t, "okay 9 h20 no extra", RegularBonus(MoodOkay, 9, 20), 1)
	eq(t, "h18 in", RegularBonus(MoodHappy, 5, 18), 1)
	eq(t, "h22 in", RegularBonus(MoodHappy, 5, 22), 1)
	eq(t, "h17 out", RegularBonus(MoodHappy, 9, 17), 0)
	eq(t, "h23 out", RegularBonus(MoodHappy, 9, 23), 0)
	eq(t, "hour -1", RegularBonus(MoodHappy, 9, -1), 0)
	eq(t, "hour 44", RegularBonus(MoodHappy, 9, 44), 0)
	eq(t, "negative loyalty", RegularBonus(MoodHappy, -3, 20), 0)
	eq(t, "unknown mood", RegularBonus(7, 9, 20), 0)
}
