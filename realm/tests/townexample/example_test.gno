package townexample_test

import (
	"strings"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/p/nt/ufmt/v0"
	town "gno.land/r/tavern/town"
	townexample "gno.land/r/tavern/townexample"
)

func TestExampleRenders(t *testing.T) {
	out := townexample.Render("")
	if !strings.Contains(out, "Supplier dashboard") {
		t.Fatalf("dashboard:\n%s", out)
	}
	names := []string{"ale", "grain", "hops", "mead"}
	goods := []int{town.GoodAle, town.GoodGrain, town.GoodHops, town.GoodMead}
	for i, g := range goods {
		want := ufmt.Sprintf("%s %d", names[i], town.GoodPriceCg(g))
		if !strings.Contains(out, want) {
			t.Fatalf("missing %q:\n%s", want, out)
		}
	}
	if strings.Contains(out, "above") || strings.Contains(out, "below") {
		t.Fatalf("empty path compared a pub:\n%s", out)
	}
}

func TestExampleComparesPubPrice(cur realm, t *testing.T) {
	ale := town.GoodPriceCg(town.GoodAle)
	if ale <= town.MinPriceCg || ale >= town.MaxPriceCg {
		t.Fatalf("ale market %d is outside a menu price that can sit either side", ale)
	}
	hi := testutils.TestAddress("ex-above")
	testing.SetRealm(testing.NewUserRealm(hi))
	town.CreateTavern(cross(cur), "Above Inn")
	town.SetPrice(cross(cur), town.MaxPriceCg)
	above := townexample.Render(hi.String())
	if !strings.Contains(above, "above") {
		t.Fatalf("pub above market:\n%s", above)
	}
	if via := townexample.Render("tavern/" + hi.String()); !strings.Contains(via, "above") {
		t.Fatalf("tavern/ path:\n%s", via)
	}

	lo := testutils.TestAddress("ex-below")
	testing.SetRealm(testing.NewUserRealm(lo))
	town.CreateTavern(cross(cur), "Below Inn")
	town.SetPrice(cross(cur), town.MinPriceCg)
	below := townexample.Render(lo.String())
	if !strings.Contains(below, "below") {
		t.Fatalf("pub below market:\n%s", below)
	}

	farm := testutils.TestAddress("ex-farm")
	testing.SetRealm(testing.NewUserRealm(farm))
	town.CreateFarm(cross(cur), "Not A Pub")
	fp := townexample.Render(farm.String())
	if !strings.Contains(fp, "not a pub") {
		t.Fatalf("farm:\n%s", fp)
	}
}
