package villagers_test

import (
	"strings"
	"testing"

	"gno.land/p/nt/testutils/v0"
	"gno.land/p/nt/ufmt/v0"
	villagers "gno.land/r/tavern/villagers"
)

// Realm state persists across test functions in this package, so every test
// uses its own addresses and tolerates villagers minted by other tests.
//
// SetTown can be called once per realm instance. TestRestrictedOnlyTown
// (a_restricted_test.gno, which sorts first) is the only test that needs the
// town unset; every other test calls townReady, which sets the town to
// fakeTown only when GetTown() is still empty and otherwise checks that the
// stored path is fakeTown. So any test passes alone and in the full suite.

// fakeTown stands in for the town realm: tests call the restricted
// functions from testing.NewCodeRealm(fakeTown).
const fakeTown = "gno.land/r/dev/fakehall"

// abortsContains runs f and fails unless it panics with a message containing substr.
// The builtin revive keeps the caller set by testing.SetRealm (see docs/spikes/findings.md).
func abortsContains(t *testing.T, substr string, f func()) {
	t.Helper()
	r := revive(f)
	if r == nil {
		t.Fatalf("expected abort containing %q, got none", substr)
	}
	if !strings.Contains(ufmt.Sprintf("%v", r), substr) {
		t.Fatalf("abort %v lacks %q", r, substr)
	}
}

// user returns a test address. Call testing.SetRealm in the test body itself:
// the override is bound to the calling frame.
func user(name string) address {
	return testutils.TestAddress(name)
}

// townReady sets the town path to fakeTown if no town is set yet. The test
// body must have called testing.SetRealm(testing.NewUserRealm(villagers.Admin())).
func townReady(cur realm, t *testing.T) {
	t.Helper()
	if villagers.GetTown() == "" {
		villagers.SetTown(cross(cur), fakeTown)
	}
	if got := villagers.GetTown(); got != fakeTown {
		t.Fatalf("setup: town is %q, want %q", got, fakeTown)
	}
}

func sameVillager(a, b villagers.Villager) bool {
	return a.ID == b.ID && a.Seed == b.Seed && a.Job == b.Job && a.Loyalty == b.Loyalty &&
		a.Traits[0] == b.Traits[0] && a.Traits[1] == b.Traits[1] &&
		a.Needs.Thirst == b.Needs.Thirst && a.Needs.Fun == b.Needs.Fun &&
		a.Needs.Energy == b.Needs.Energy && a.NeedsAt == b.NeedsAt
}

func showVillager(v villagers.Villager) string {
	return ufmt.Sprintf("{ID %s Seed %d Job %d Loyalty %d Traits %d,%d Needs %d/%d/%d NeedsAt %d}",
		v.ID, v.Seed, v.Job, v.Loyalty, v.Traits[0], v.Traits[1],
		v.Needs.Thirst, v.Needs.Fun, v.Needs.Energy, v.NeedsAt)
}
