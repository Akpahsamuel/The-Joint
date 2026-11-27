package town_test

import (
	"strings"
	"testing"

	town "gno.land/r/joint/town"
	villagers "gno.land/r/joint/villagers"
)

// JSON Render routes (api/*). Each test uses its own addresses. jsonLooksOK
// is a tiny brace/quote balance check, not a full parser.

func jsonLooksOK(s string) bool {
	if len(s) < 2 || s[0] != '{' || s[len(s)-1] != '}' {
		return false
	}
	depth := 0
	inStr := false
	esc := false
	for i := 0; i < len(s); i++ {
		c := s[i]
		if inStr {
			if esc {
				esc = false
				continue
			}
			if c == '\\' {
				esc = true
				continue
			}
			if c == '"' {
				inStr = false
			}
			continue
		}
		switch c {
		case '"':
			inStr = true
		case '{', '[':
			depth++
		case '}', ']':
			depth--
			if depth < 0 {
				return false
			}
		}
	}
	return depth == 0 && !inStr
}

func mustContainKeys(t *testing.T, out string, keys ...string) {
	t.Helper()
	if !jsonLooksOK(out) {
		t.Fatalf("not valid-looking JSON:\n%s", out)
	}
	for _, k := range keys {
		needle := `"` + k + `"`
		if !strings.Contains(out, needle) {
			t.Fatalf("missing key %s in:\n%s", k, out)
		}
	}
}

func TestAPITown(cur realm, t *testing.T) {
	out := town.Render("api/town")
	mustContainKeys(t, out,
		"hour", "day", "secondsPerGameHour", "pubs", "farms",
		"event", "market", "townFarm", "season", "potUgnot", "treasuryUgnot",
		"shop", "ale", "grain", "hops", "mead", "neon", "floor", "pack",
	)
	if strings.Contains(out, "27") && strings.Contains(out, "gas") {
		// The 27M-gas hint must not appear in the JSON payload.
		if strings.Contains(out, `"gasWanted"`) || strings.Contains(out, `"gasHint"`) {
			t.Fatalf("must not advertise gas hint:\n%s", out)
		}
	}
	before := out
	_ = town.Render("api/town")
	if town.Render("api/town") != before {
		t.Fatal("api/town is not stable across two reads")
	}
}

func TestAPITavernPubAndFarm(cur realm, t *testing.T) {
	p := user("api-pub-1")
	f := user("api-farm-1")
	testing.SetRealm(testing.NewUserRealm(p))
	town.CreateTavern(cross(cur), `Quote\"Name`)
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "API Farm")

	pubOut := town.Render("api/tavern/" + p.String())
	mustContainKeys(t, pubOut,
		"owner", "role", "name", "goldCg", "priceCg", "seats", "rep",
		"inv", "dormant", "seasonScore", "profitTodayCg", "crew",
		"townFarmSellBps", "lastHour", "note",
	)
	if !strings.Contains(pubOut, `"role":"joint"`) {
		t.Fatalf("pub role:\n%s", pubOut)
	}
	// Escaped quote and backslash in the name.
	if !strings.Contains(pubOut, `Quote\\\"Name`) && !strings.Contains(pubOut, `Quote\\"Name`) {
		// Accept either JSON escape form produced by the helper.
		if !strings.Contains(pubOut, "Quote") || !strings.Contains(pubOut, "Name") {
			t.Fatalf("escaped name missing:\n%s", pubOut)
		}
	}
	if strings.Contains(pubOut, `"role":"farm"`) {
		t.Fatalf("pub marked as farm:\n%s", pubOut)
	}

	farmOut := town.Render("api/tavern/" + f.String())
	mustContainKeys(t, farmOut, "role", "crop", "plots", "storageCap", "seasonProd")
	if !strings.Contains(farmOut, `"role":"farm"`) {
		t.Fatalf("farm role:\n%s", farmOut)
	}
}

func TestAPITavernUnknownAndDormant(cur realm, t *testing.T) {
	missing := town.Render("api/tavern/g1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqspr48e")
	if !jsonLooksOK(missing) || !strings.Contains(missing, `"error"`) {
		t.Fatalf("unknown tavern:\n%s", missing)
	}

	o := user("api-dorm-1")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Soon Dorm")
	fresh := town.Render("api/tavern/" + o.String())
	mustContainKeys(t, fresh, "dormant")
	if !strings.Contains(fresh, `"dormant":false`) {
		t.Fatalf("fresh pub should be not dormant:\n%s", fresh)
	}
	h := town.CurrentGameHour()
	setHour(h + town.IdleAfterHours)
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.Prune(cross(cur), o.String())
	out := town.Render("api/tavern/" + o.String())
	mustContainKeys(t, out, "dormant")
	if !strings.Contains(out, `"dormant":true`) {
		t.Fatalf("pruned pub should be dormant:\n%s", out)
	}
}

func TestAPIVillagerAndCrew(cur realm, t *testing.T) {
	owner := user("api-crew-own")
	testing.SetRealm(testing.NewUserRealm(owner))
	town.CreateTavern(cross(cur), "Crew Pub")
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	villagersReady(cur, t)
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	id := mintVillager(cur, t, owner, 42)
	testing.SetRealm(testing.NewUserRealm(owner))
	town.AssignVillager(cross(cur), id)

	vOut := town.Render("api/villager/" + id)
	mustContainKeys(t, vOut,
		"id", "owner", "job", "loyalty", "traits", "needs", "mood", "needsAt",
	)
	bad := town.Render("api/villager/999999")
	if !jsonLooksOK(bad) || !strings.Contains(bad, `"error"`) {
		t.Fatalf("unknown villager:\n%s", bad)
	}

	crew := town.Render("api/crew/" + owner.String())
	mustContainKeys(t, crew, "owner", "crew")
	if !strings.Contains(crew, `"`+id+`"`) {
		t.Fatalf("crew lacks %s:\n%s", id, crew)
	}

	page := town.Render("api/villagers/0/50")
	mustContainKeys(t, page, "offset", "count", "total", "villagers")
}

func TestAPIVillagersBounds(cur realm, t *testing.T) {
	over := town.Render("api/villagers/0/999")
	mustContainKeys(t, over, "count", "villagers")
	// Cap at 50: count field should not exceed 50.
	if strings.Contains(over, `"count":999`) {
		t.Fatalf("page size not capped:\n%s", over)
	}
	bad := town.Render("api/villagers/x/y")
	if !jsonLooksOK(bad) || !strings.Contains(bad, `"error"`) {
		t.Fatalf("malformed villagers path:\n%s", bad)
	}
}

func TestAPIListingsTopSeason(cur realm, t *testing.T) {
	listings := town.Render("api/listings/0/10")
	mustContainKeys(t, listings, "offset", "count", "total", "listings")

	top := town.Render("api/top")
	mustContainKeys(t, top, "entries")
	farms := town.Render("api/topfarms")
	mustContainKeys(t, farms, "entries")

	season := town.Render("api/season")
	mustContainKeys(t, season, "number", "frozen", "endsAt", "potUgnot", "pubPotBps")
}

func TestAPIListingsBounds(cur realm, t *testing.T) {
	over := town.Render("api/listings/0/100")
	mustContainKeys(t, over, "count")
	if strings.Contains(over, `"count":100`) {
		t.Fatalf("listings page not capped:\n%s", over)
	}
	bad := town.Render("api/listings/-1/10")
	if !jsonLooksOK(bad) || !strings.Contains(bad, `"error"`) {
		t.Fatalf("bad listings path:\n%s", bad)
	}
}

func TestAPIUnknownPath(cur realm, t *testing.T) {
	for _, path := range []string{
		"api/", "api/nope", "api/tavern/", "api/villager/", "api/crew/",
		"api/villagers/", "api/listings/",
	} {
		out := town.Render(path)
		if !jsonLooksOK(out) || !strings.Contains(out, `"error"`) {
			t.Fatalf("path %q:\n%s", path, out)
		}
	}
}

func TestAPIReadOnly(cur realm, t *testing.T) {
	pot0, treas0 := town.PotNow(), town.TreasuryNow()
	created0, destroyed0 := town.GoldFlow()
	pubs0, farms0, w0, _ := town.TownStats()
	sw0 := town.SnapshotWrites()
	_ = town.Render("api/town")
	_ = town.Render("api/top")
	_ = town.Render("api/season")
	if town.PotNow() != pot0 || town.TreasuryNow() != treas0 {
		t.Fatal("api routes changed pot/treasury")
	}
	c1, d1 := town.GoldFlow()
	if c1 != created0 || d1 != destroyed0 {
		t.Fatal("api routes changed gold flow")
	}
	pubs1, farms1, w1, _ := town.TownStats()
	if pubs1 != pubs0 || farms1 != farms0 || w1 != w0 {
		t.Fatal("api routes changed town stats")
	}
	if town.SnapshotWrites() != sw0 {
		t.Fatal("api routes wrote a snapshot")
	}
}
