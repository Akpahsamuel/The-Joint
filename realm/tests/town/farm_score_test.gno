package town_test

import (
	"testing"

	town "gno.land/r/tavern/town"
)

// Farms are scored by units harvested this season, capped per day, and only
// on the farm board. Selling the crop for gold does not score again. Pubs
// stay on the profit board.

func TestFarmScoreByHarvestNotGold(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := (town.CurrentGameHour()/24+1)*24 + 1
	setHour(h)

	f := user("score-farm")
	o := user("score-pub")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Score Farm")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Score Inn")
	setHour(h + 10)
	testing.SetRealm(testing.NewUserRealm(f))
	town.Settle(cross(cur), f.String())
	farm := town.GetTavern(f.String())
	gained := farm.Inv[town.GoodGrain] - town.FarmStartGrain
	if gained <= 0 || farm.SeasonProd != gained {
		t.Fatalf("harvest %d, SeasonProd %d", gained, farm.SeasonProd)
	}
	if farm.SeasonProd <= town.DailyFarmScoreCap && farm.SeasonScore != farm.SeasonProd {
		t.Fatalf("score %d, prod %d", farm.SeasonScore, farm.SeasonProd)
	}
	fs, fok := inFarmTop(f)
	if !fok || fs != farm.SeasonScore {
		t.Fatalf("farm board %d/%v, score %d", fs, fok, farm.SeasonScore)
	}
	if _, onPub := inTop(f); onPub {
		t.Fatalf("farm is on the pub board")
	}
	gold := farm.GoldCg
	prod, score := farm.SeasonProd, farm.SeasonScore
	town.SellGood(cross(cur), town.GoodGrain, 1)
	after := town.GetTavern(f.String())
	if after.GoldCg <= gold {
		t.Fatalf("sale did not pay gold: %d -> %d", gold, after.GoldCg)
	}
	if after.SeasonProd != prod || after.SeasonScore != score {
		t.Fatalf("sale changed farm score prod %d->%d score %d->%d", prod, after.SeasonProd, score, after.SeasonScore)
	}
	if s, ok := inFarmTop(f); !ok || s != score {
		t.Fatalf("farm board after sale %d/%v", s, ok)
	}
	if _, onPub := inTop(f); onPub {
		t.Fatalf("sale put the farm on the pub board")
	}

	testing.SetRealm(testing.NewUserRealm(o))
	town.Settle(cross(cur), o.String())
	pub := town.GetTavern(o.String())
	if pub.SeasonProd != 0 || pub.SeasonScore <= 0 {
		t.Fatalf("pub score path: prod %d score %d", pub.SeasonProd, pub.SeasonScore)
	}
	ps, pok := inTop(o)
	if !pok || ps != pub.SeasonScore {
		t.Fatalf("pub board %d/%v, score %d", ps, pok, pub.SeasonScore)
	}
	if _, onFarm := inFarmTop(o); onFarm {
		t.Fatalf("pub is on the farm board")
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestFarmLeaderboardSeparate(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := (town.CurrentGameHour()/24+1)*24 + 2
	setHour(h)

	f := user("board-farm")
	o := user("board-pub")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Board Farm")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Board Inn")
	setHour(h + 4)
	testing.SetRealm(testing.NewUserRealm(f))
	town.Settle(cross(cur), f.String())
	testing.SetRealm(testing.NewUserRealm(o))
	town.Settle(cross(cur), o.String())

	pubs := town.Top()
	farms := town.TopFarms()
	farmListed, pubListed := false, false
	for i := 0; i < len(pubs); i++ {
		if pubs[i].Owner == f.String() {
			t.Fatalf("farm %s is on the pub board", f)
		}
		if pubs[i].Owner == o.String() {
			pubListed = true
		}
	}
	for i := 0; i < len(farms); i++ {
		if farms[i].Owner == o.String() {
			t.Fatalf("pub %s is on the farm board", o)
		}
		if farms[i].Owner == f.String() {
			farmListed = true
		}
	}
	if !farmListed || !pubListed {
		t.Fatalf("farm listed %v, pub listed %v", farmListed, pubListed)
	}
	if town.GetTavern(f.String()).SeasonProd <= 0 || town.GetTavern(o.String()).SeasonProd != 0 {
		t.Fatalf("prod farm %d pub %d", town.GetTavern(f.String()).SeasonProd, town.GetTavern(o.String()).SeasonProd)
	}

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}
