package town_test

import (
	"testing"

	town "gno.land/r/tavern/town"
)

// A business opened during a live season is already in that generation.
// Its first settle must not take the season-clear path.

func TestCreateMatchesLiveSeasonGen(cur realm, t *testing.T) {
	finishSeason(cur, t)
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.StartSeason(cross(cur), 3600)
	gen := town.SeasonGen()
	if gen <= 0 {
		t.Fatalf("season generation %d", gen)
	}
	o := user("scoregen-pub")
	f := user("scoregen-farm")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Scoregen Inn")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Scoregen Farm")
	if g := town.GetTavern(o.String()); g.ScoreGen != gen {
		t.Fatalf("pub ScoreGen %d, season %d", g.ScoreGen, gen)
	}
	if g := town.GetTavern(f.String()); g.ScoreGen != gen {
		t.Fatalf("farm ScoreGen %d, season %d", g.ScoreGen, gen)
	}
}
