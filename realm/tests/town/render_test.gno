package town_test

import (
	"strings"
	"testing"

	"gno.land/p/joint/townmath"
	"gno.land/p/nt/ufmt/v0"
	town "gno.land/r/joint/town"
	villagers "gno.land/r/joint/villagers"
)

// gnoweb Render is read-only Markdown. These tests share the town realm, so
// they use their own addresses. An empty market is only guaranteed when this
// file runs before any listing is opened (alone, or before TestRenderMarketPage).

func TestRenderHome(cur realm, t *testing.T) {
	for _, path := range []string{"", "/"} {
		out := town.Render(path)
		if out == "" {
			t.Fatalf("Render(%q) is empty", path)
		}
		for _, want := range []string{
			"The Joint", "ale", "grain", "hops", "mead",
			"Top", "Top farms", "Town needs", "Income is not promised",
		} {
			if !strings.Contains(out, want) {
				t.Fatalf("Render(%q) lacks %q:\n%s", path, want, out)
			}
		}
	}
}

func TestRenderNeeds(cur realm, t *testing.T) {
	if town.GoodBaseCg(town.GoodAle) != 600 || town.GoodBaseCg(town.GoodGrain) != 200 ||
		town.GoodBaseCg(town.GoodHops) != 350 || town.GoodBaseCg(town.GoodMead) != 1100 {
		t.Fatalf("bases %d %d %d %d",
			town.GoodBaseCg(town.GoodAle), town.GoodBaseCg(town.GoodGrain),
			town.GoodBaseCg(town.GoodHops), town.GoodBaseCg(town.GoodMead))
	}
	line := townmath.MulBps(town.GoodBaseCg(town.GoodGrain), 13000)
	// Raise the grain price over the scarce band. Each new pub buys once at
	// the Town Farm price it sees, which is the whole order.
	for i := 0; i < 30 && town.GoodPriceCg(town.GoodGrain) < line; i++ {
		o := user(ufmt.Sprintf("rn-drain-%d", i))
		testing.SetRealm(testing.NewUserRealm(o))
		town.CreateTavern(cross(cur), ufmt.Sprintf("RN drain %d", i))
		for n := 0; n < 3 && town.GoodPriceCg(town.GoodGrain) < line; n++ {
			g := town.GetTavern(o.String())
			unit := townmath.TownFarmSellCg(town.GoodPriceCg(town.GoodGrain), town.TownFarmSellBpsFor(o.String()))
			if unit < 1 || g.GoldCg < unit {
				break
			}
			qty := g.GoldCg / unit
			if qty > 100 {
				qty = 100
			}
			used := g.TFBought
			if g.TFDay != town.CurrentGameHour()/24 {
				used = 0
			}
			if room := int64(120) - used; qty > room {
				qty = room
			}
			if qty < 1 {
				break
			}
			town.BuyGood(cross(cur), town.GoodGrain, qty)
		}
	}
	if got := town.GoodPriceCg(town.GoodGrain); got < line {
		t.Fatalf("grain price %d, want at least %d (base %d)", got, line, town.GoodBaseCg(town.GoodGrain))
	}
	out := town.Render("needs")
	if out == "" {
		t.Fatal("needs page is empty")
	}
	pubs, farms, _, _ := town.TownStats()
	if !strings.Contains(out, ufmt.Sprintf("Joints: %d", pubs)) || !strings.Contains(out, ufmt.Sprintf("Farms: %d", farms)) {
		t.Fatalf("needs counts pubs %d farms %d:\n%s", pubs, farms, out)
	}
	if !strings.Contains(strings.ToLower(out), "scarce") || !strings.Contains(strings.ToLower(out), "farm") {
		t.Fatalf("needs wording:\n%s", out)
	}
	if strings.Contains(out, "Town supply looks steady.") {
		t.Fatalf("steady while grain is scarce:\n%s", out)
	}
}

func TestRenderMarketEmpty(cur realm, t *testing.T) {
	out := town.Render("market")
	if out == "" {
		t.Fatal("market page is empty")
	}
	if town.ListingCount() == 0 {
		if !strings.Contains(out, "No listings") {
			t.Fatalf("empty market should say so:\n%s", out)
		}
		return
	}
	// With listings from earlier tests the page must show them, not the empty note.
	if strings.Contains(out, "No listings") {
		t.Fatalf("market has %d listings but says none:\n%s", town.ListingCount(), out)
	}
}

func TestRenderMarketPage(cur realm, t *testing.T) {
	farms := []address{user("rm-farm-a"), user("rm-farm-b"), user("rm-farm-c")}
	names := []string{"RM Farm A", "RM Farm B", "RM Farm C"}
	counts := []int{4, 4, 3}
	for i := 0; i < len(farms); i++ {
		testing.SetRealm(testing.NewUserRealm(farms[i]))
		town.CreateFarm(cross(cur), names[i])
		for j := 0; j < counts[i]; j++ {
			town.ListGoods(cross(cur), town.GoodGrain, 1, 50+int64(i*4+j))
		}
	}
	total := town.ListingCount()
	if total < 11 {
		t.Fatalf("listings %d, want at least 11", total)
	}
	rows1 := town.Listings(0, 10)
	rows2 := town.Listings(10, 10)
	if len(rows1) != 10 {
		t.Fatalf("page 1 api %d", len(rows1))
	}
	rest := total - 10
	if rest > 10 {
		rest = 10
	}
	if len(rows2) != rest {
		t.Fatalf("page 2 api %d, want %d", len(rows2), rest)
	}
	p1 := town.Render("market")
	p2 := town.Render("market?page=2")
	row := func(id uint64) string { return ufmt.Sprintf("\n| %d |", id) }
	for _, l := range rows1 {
		if !strings.Contains(p1, row(l.ID)) {
			t.Fatalf("page 1 lacks listing %d:\n%s", l.ID, p1)
		}
	}
	for _, l := range rows2 {
		if !strings.Contains(p2, row(l.ID)) {
			t.Fatalf("page 2 lacks listing %d:\n%s", l.ID, p2)
		}
	}
	if strings.Contains(p2, row(rows1[0].ID)) {
		t.Fatalf("page 2 repeated page 1:\n%s", p2)
	}
	bad := town.Render("market?page=-5")
	if bad == "" || !strings.Contains(bad, "Invalid page") || !strings.Contains(bad, row(rows1[0].ID)) {
		t.Fatalf("bad page:\n%s", bad)
	}
	if end := town.Render("market?page=99999"); !strings.Contains(end, "No more listings") {
		t.Fatalf("past the end:\n%s", end)
	}
	if huge := town.Render("market?page=99999999"); !strings.Contains(huge, "No more listings") {
		t.Fatalf("huge page:\n%s", huge)
	}
	zero := town.Render("market?page=0")
	if strings.Contains(zero, "Invalid page") || !strings.Contains(zero, row(rows1[0].ID)) {
		t.Fatalf("page 0:\n%s", zero)
	}
}

func TestRenderUnknownTavern(cur realm, t *testing.T) {
	out := town.Render("tavern/" + user("ru-missing").String())
	if !strings.Contains(out, "No joint") {
		t.Fatalf("unknown tavern:\n%s", out)
	}
	if biz := town.Render("business/" + user("ru-missing-b").String()); !strings.Contains(biz, "No joint") {
		t.Fatalf("unknown business:\n%s", biz)
	}
}

func TestRenderPubAndFarm(cur realm, t *testing.T) {
	pub := user("rp-pub")
	testing.SetRealm(testing.NewUserRealm(pub))
	town.CreateTavern(cross(cur), "Red Lion")
	farm := user("rp-farm")
	testing.SetRealm(testing.NewUserRealm(farm))
	town.CreateFarm(cross(cur), "Hop Field")

	pp := town.Render("tavern/" + pub.String())
	if !strings.Contains(pp, "Crew") || !strings.Contains(pp, "seats") || !strings.Contains(pp, "Red Lion") {
		t.Fatalf("pub page:\n%s", pp)
	}
	fp := town.Render("business/" + farm.String())
	if !strings.Contains(fp, "plots") || !strings.Contains(fp, "crop") || !strings.Contains(fp, "Hop Field") {
		t.Fatalf("farm page:\n%s", fp)
	}
	if strings.Contains(fp, "seats") {
		t.Fatalf("farm page shows seats:\n%s", fp)
	}
}

func TestRenderVillager(cur realm, t *testing.T) {
	o := user("rv-owner")
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	villagersReady(cur, t)
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	id := mintVillager(cur, t, o, 19)
	page := town.Render("villager/" + id)
	if !strings.Contains(page, id) || !strings.Contains(page, o.String()) {
		t.Fatalf("villager page:\n%s", page)
	}
	if !strings.Contains(page, "loyalty") || !strings.Contains(page, "mood") {
		t.Fatalf("villager page lacks needs:\n%s", page)
	}
	unknown := town.Render("villager/999999999999")
	if !strings.Contains(unknown, "No such villager") {
		t.Fatalf("unknown villager:\n%s", unknown)
	}
}

func TestRenderBadPath(cur realm, t *testing.T) {
	for _, path := range []string{"nonsense", "tavern/", "villager/"} {
		out := town.Render(path)
		if out == "" {
			t.Fatalf("Render(%q) is empty", path)
		}
	}
}

func TestRenderEscapesName(cur realm, t *testing.T) {
	o := user("re-escape")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "[x](http://evil)")
	out := town.Render("tavern/" + o.String())
	if strings.Contains(out, "[x](http://evil)") || strings.Contains(out, "](http://evil)") {
		t.Fatalf("markdown link injected:\n%s", out)
	}
	if !strings.Contains(out, "xhttp://evil") {
		t.Fatalf("escaped name missing:\n%s", out)
	}
}

func TestRenderAbsoluteLinks(cur realm, t *testing.T) {
	home := town.Render("")
	if !strings.Contains(home, "/r/joint/town:market") || !strings.Contains(home, "/r/joint/town:needs") {
		t.Fatalf("home links:\n%s", home)
	}
	if strings.Contains(home, "](market)") || strings.Contains(home, "](needs)") {
		t.Fatalf("relative gnoweb link:\n%s", home)
	}
	f := user("rl-farm")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Link Farm")
	town.ListGoods(cross(cur), town.GoodGrain, 1, 50)
	page := town.Render("market?page=2")
	if !strings.Contains(page, "/r/joint/town:market?page=") {
		t.Fatalf("market page link:\n%s", page)
	}
	if strings.Contains(page, "](market?page=") {
		t.Fatalf("relative market link:\n%s", page)
	}
}

func TestRenderEscapesAngles(cur realm, t *testing.T) {
	o := user("re-angle")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "<http://e.com>")
	out := town.Render("tavern/" + o.String())
	if strings.Contains(out, "<http:") {
		t.Fatalf("autolink left in name:\n%s", out)
	}
	if strings.Contains(out, "<") || strings.Contains(out, ">") {
		t.Fatalf("angles left in displayed name:\n%s", out)
	}
	if !strings.Contains(out, "http://e.com") {
		t.Fatalf("escaped name missing:\n%s", out)
	}
}

func TestRenderTableDelimiters(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	fastClock()
	town.SetSecondsPerGameHour(cross(cur), 10)
	h := (town.CurrentGameHour()/24+1)*24 + 3
	setHour(h)

	f := user("rt-farm")
	o := user("rt-pub")
	testing.SetRealm(testing.NewUserRealm(f))
	town.CreateFarm(cross(cur), "Delim Farm")
	town.ListGoods(cross(cur), town.GoodGrain, 1, 55)
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Delim Inn")
	setHour(h + 6)
	testing.SetRealm(testing.NewUserRealm(f))
	town.Settle(cross(cur), f.String())
	testing.SetRealm(testing.NewUserRealm(o))
	town.Settle(cross(cur), o.String())

	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)

	home := town.Render("")
	board := "| rank | owner | score |\n| --- | --- | --- |\n"
	if n := strings.Count(home, board); n < 2 {
		t.Fatalf("leaderboard delimiters %d, want 2:\n%s", n, home)
	}
	market := town.Render("market")
	row := "| id | seller | good | qty | priceCg |\n| --- | --- | --- | --- | --- |\n"
	if !strings.Contains(market, row) {
		t.Fatalf("market delimiter:\n%s", market)
	}
}

func TestRenderReadOnly(cur realm, t *testing.T) {
	o := user("rr-pub")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Still Inn")
	before := town.GetTavern(o.String())
	pot := town.PotNow()
	c0, d0 := town.GoldFlow()
	p0, f0, w0, pr0 := town.TownStats()
	var sup [4]int64
	for g := 0; g < 4; g++ {
		sup[g] = town.MarketSupply(g)
	}
	n := town.ListingCount()
	writes := town.SnapshotWrites()
	day := town.CurrentGameHour() / 24
	seed, seeded := town.DaySeed(day)

	_ = town.Render("")
	_ = town.Render("/")
	_ = town.Render("needs")
	_ = town.Render("market")
	_ = town.Render("tavern/" + o.String())
	_ = town.Render("villager/1")
	_ = town.Render("nonsense")

	after := town.GetTavern(o.String())
	if after.GoldCg != before.GoldCg || after.Stock != before.Stock || after.LastHour != before.LastHour ||
		after.PriceCg != before.PriceCg || after.Rep != before.Rep || after.SeasonScore != before.SeasonScore ||
		after.Inv != before.Inv || after.Dormant != before.Dormant {
		t.Fatalf("render changed tavern %+v -> %+v", *before, *after)
	}
	c1, d1 := town.GoldFlow()
	p1, f1, w1, pr1 := town.TownStats()
	if pot != town.PotNow() || c1 != c0 || d1 != d0 || p1 != p0 || f1 != f0 || w1 != w0 || pr1 != pr0 ||
		town.ListingCount() != n || town.SnapshotWrites() != writes {
		t.Fatalf("render changed pot/flow/stats/listings")
	}
	for g := 0; g < 4; g++ {
		if town.MarketSupply(g) != sup[g] {
			t.Fatalf("render changed supply of good %d", g)
		}
	}
	if s, ok := town.DaySeed(day); s != seed || ok != seeded {
		t.Fatalf("render stored a day seed")
	}
}
