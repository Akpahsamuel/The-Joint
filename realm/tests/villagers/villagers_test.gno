package villagers_test

import (
	"chain"
	"strconv"
	"testing"

	"gno.land/p/tavern/townmath"
	villagers "gno.land/r/tavern/villagers"
)

const maxSeed = ^uint64(0)

// wantTraits and wantJob are the roll formulas, written from the design.
func wantTraits(seed uint64) [2]int {
	a := int(townmath.Mix(seed) % 8)
	b := int((uint64(a) + 1 + townmath.Mix(seed^0x5A5A)%7) % 8)
	return [2]int{a, b}
}

func wantJob(seed uint64) int64 {
	return int64(townmath.Mix(seed^0xA5A5) % 4)
}

// SetTown: admin only, refuses coins and an empty path, works once.
func TestSetTownOnce(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(user("vs-mallory")))
	abortsContains(t, "villagers: admin only", func() { villagers.SetTown(cross(cur), fakeTown) })
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/other"))
	abortsContains(t, "villagers: admin only", func() { villagers.SetTown(cross(cur), fakeTown) })

	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	before := villagers.GetTown()
	testing.SetOriginSend(chain.NewCoins(chain.NewCoin("ugnot", 1)))
	abortsContains(t, "takes no coins", func() { villagers.SetTown(cross(cur), fakeTown) })
	testing.SetOriginSend(chain.NewCoins())
	abortsContains(t, "town path is empty", func() { villagers.SetTown(cross(cur), "") })
	if villagers.GetTown() != before {
		t.Fatalf("refused SetTown calls changed the town: %q -> %q", before, villagers.GetTown())
	}

	if before == "" {
		villagers.SetTown(cross(cur), fakeTown)
	}
	if villagers.GetTown() != fakeTown {
		t.Fatalf("GetTown = %q, want %q", villagers.GetTown(), fakeTown)
	}
	abortsContains(t, "villagers: town already set", func() { villagers.SetTown(cross(cur), fakeTown) })
	abortsContains(t, "villagers: town already set", func() { villagers.SetTown(cross(cur), "gno.land/r/dev/other") })
	if villagers.GetTown() != fakeTown {
		t.Fatalf("second SetTown changed the town to %q", villagers.GetTown())
	}
}

// Same seed, same villager; different seeds usually differ.
func TestMintDeterministic(cur realm, t *testing.T) {
	owner := user("vd-owner")
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	townReady(cur, t)
	testing.SetRealm(testing.NewCodeRealm(fakeTown))
	a := villagers.GetVillager(villagers.MintFor(cross(cur), owner, 12345, 50))
	b := villagers.GetVillager(villagers.MintFor(cross(cur), owner, 12345, 50))
	if a.ID == b.ID {
		t.Fatalf("two mints share id %s", a.ID)
	}
	if a.Seed != 12345 || b.Seed != 12345 || a.Traits != b.Traits || a.Job != b.Job ||
		a.Loyalty != b.Loyalty || a.Needs != b.Needs || a.NeedsAt != b.NeedsAt {
		t.Fatalf("same seed differs: %s vs %s", showVillager(a), showVillager(b))
	}
	if a.Traits != wantTraits(12345) || a.Job != wantJob(12345) {
		t.Fatalf("roll = %s, want traits %v job %d", showVillager(a), wantTraits(12345), wantJob(12345))
	}
	if villagers.RollTraits(12345) != a.Traits || villagers.RollJob(12345) != a.Job {
		t.Fatalf("RollTraits/RollJob disagree with the minted record")
	}

	seen := map[string]bool{}
	for s := uint64(1); s <= 20; s++ {
		tr, j := villagers.RollTraits(s), villagers.RollJob(s)
		seen[strconv.Itoa(tr[0])+"/"+strconv.Itoa(tr[1])+"/"+strconv.FormatInt(j, 10)] = true
	}
	if len(seen) < 10 {
		t.Fatalf("20 seeds gave only %d distinct rolls", len(seen))
	}
}

// The two traits always differ and stay in 0..7.
func TestTraitsAlwaysDistinct(cur realm, t *testing.T) {
	seeds := []uint64{0, maxSeed, maxSeed - 1, 0x5A5A, 0xA5A5}
	for s := uint64(1); len(seeds) < 300; s++ {
		seeds = append(seeds, s*0x9E3779B97F4A7C15)
	}
	for _, s := range seeds {
		tr := villagers.RollTraits(s)
		if tr[0] < 0 || tr[0] >= villagers.TraitCount || tr[1] < 0 || tr[1] >= villagers.TraitCount {
			t.Fatalf("seed %d: trait out of range %v", s, tr)
		}
		if tr[0] == tr[1] {
			t.Fatalf("seed %d: equal traits %v", s, tr)
		}
		if tr != wantTraits(s) {
			t.Fatalf("seed %d: traits %v, want %v", s, tr, wantTraits(s))
		}
	}

	owner := user("vd-distinct")
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	townReady(cur, t)
	testing.SetRealm(testing.NewCodeRealm(fakeTown))
	for _, s := range []uint64{0, maxSeed} {
		v := villagers.GetVillager(villagers.MintFor(cross(cur), owner, s, 0))
		if v.Traits != villagers.RollTraits(s) || v.Traits[0] == v.Traits[1] || v.Seed != s {
			t.Fatalf("minted seed %d: %s", s, showVillager(v))
		}
	}
}

func TestJobRange(cur realm, t *testing.T) {
	var hits [4]int
	for s := uint64(0); s < 300; s++ {
		j := villagers.RollJob(s)
		if j < villagers.JobRegular || j > villagers.JobBarkeep {
			t.Fatalf("seed %d: job %d out of range", s, j)
		}
		if j != wantJob(s) {
			t.Fatalf("seed %d: job %d, want %d", s, j, wantJob(s))
		}
		hits[j]++
	}
	for j := 0; j < 4; j++ {
		if hits[j] == 0 {
			t.Fatalf("job %d never rolled in 300 seeds: %v", j, hits)
		}
	}
	if j := villagers.RollJob(maxSeed); j < 0 || j > 3 {
		t.Fatalf("max seed: job %d", j)
	}
	if villagers.JobRegular != 0 || villagers.JobBard != 1 || villagers.JobCook != 2 || villagers.JobBarkeep != 3 {
		t.Fatalf("job constants changed")
	}

	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	townReady(cur, t)
	testing.SetRealm(testing.NewCodeRealm(fakeTown))
	v := villagers.GetVillager(villagers.MintFor(cross(cur), user("vd-job"), 777, 0))
	if v.Job != villagers.RollJob(777) {
		t.Fatalf("minted job %d, want %d", v.Job, villagers.RollJob(777))
	}
}

// A new villager starts at loyalty 3, needs 8000 each, NeedsAt = hoursNow,
// owned by to, with the next sequential id.
func TestMintStartValues(cur realm, t *testing.T) {
	bob := user("vm-bob")
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	townReady(cur, t)
	testing.SetRealm(testing.NewCodeRealm(fakeTown))
	count0 := villagers.Count()
	for i := 0; i < 3; i++ {
		seed := uint64(1000 + i)
		id := villagers.MintFor(cross(cur), bob, seed, 77)
		if want := strconv.Itoa(count0 + i + 1); id != want {
			t.Fatalf("mint %d: id %q, want %q", i, id, want)
		}
		if villagers.Count() != count0+i+1 {
			t.Fatalf("mint %d: count %d, want %d", i, villagers.Count(), count0+i+1)
		}
		v := villagers.GetVillager(id)
		if v.ID != id || v.Seed != seed || v.Loyalty != 3 || v.NeedsAt != 77 ||
			v.Needs.Thirst != 8000 || v.Needs.Fun != 8000 || v.Needs.Energy != 8000 ||
			v.Traits != villagers.RollTraits(seed) || v.Job != villagers.RollJob(seed) {
			t.Fatalf("mint %d: start values %s", i, showVillager(v))
		}
		if villagers.OwnerOf(id) != bob {
			t.Fatalf("mint %d: owner %s, want bob", i, villagers.OwnerOf(id))
		}
	}

	// An invalid recipient aborts and uses no id.
	n := villagers.Count()
	abortsContains(t, "invalid address", func() { villagers.MintFor(cross(cur), address(""), 1, 77) })
	abortsContains(t, "invalid address", func() { villagers.MintFor(cross(cur), address("g1notanaddress"), 1, 77) })
	if villagers.Count() != n {
		t.Fatalf("refused mint changed the count: %d -> %d", n, villagers.Count())
	}
	if id := villagers.MintFor(cross(cur), bob, 1, 77); id != strconv.Itoa(n+1) {
		t.Fatalf("id after a refused mint = %q, want %d", id, n+1)
	}
}

// NeedsNow and MoodNow project with townmath.Decay and store nothing.
func TestNeedsNowMatchesDecay(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	townReady(cur, t)
	testing.SetRealm(testing.NewCodeRealm(fakeTown))
	id := villagers.MintFor(cross(cur), user("vn-owner"), 31337, 1000)
	v := villagers.GetVillager(id)
	mods := villagers.CombinedMods(v.Traits)
	for _, h := range []int64{0, 4, 40, 500} {
		want := townmath.Decay(v.Needs, mods, h)
		if got := villagers.NeedsNow(id, 1000+h); got != want {
			t.Fatalf("NeedsNow after %d h = %+v, want %+v", h, got, want)
		}
		if got := villagers.MoodNow(id, 1000+h); got != townmath.Mood(want) {
			t.Fatalf("MoodNow after %d h = %d, want %d", h, got, townmath.Mood(want))
		}
	}
	if got := villagers.NeedsNow(id, 990); got != v.Needs {
		t.Fatalf("NeedsNow before NeedsAt = %+v, want %+v", got, v.Needs)
	}
	if after := villagers.GetVillager(id); !sameVillager(v, after) {
		t.Fatalf("projection stored something: %s -> %s", showVillager(v), showVillager(after))
	}
}

// Unknown or non-canonical ids abort on every read and restricted call.
func TestUnknownVillager(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	townReady(cur, t)
	testing.SetRealm(testing.NewCodeRealm(fakeTown))
	villagers.MintFor(cross(cur), user("vu-owner"), 3, 0) // so id "1" exists
	for _, id := range []string{"0", "999999999999", "", "abc", "01", "-1", "1x", "1234567890123", " 1"} {
		abortsContains(t, "villagers: no such villager", func() { villagers.GetVillager(id) })
		abortsContains(t, "villagers: no such villager", func() { villagers.NeedsNow(id, 5) })
		abortsContains(t, "villagers: no such villager", func() { villagers.MoodNow(id, 5) })
		abortsContains(t, "villagers: no such villager", func() { villagers.OwnerOf(id) })
		abortsContains(t, "villagers: no such villager", func() { villagers.ApplyRound(cross(cur), id, 5) })
		abortsContains(t, "villagers: no such villager", func() { villagers.ApplyDayOff(cross(cur), id, 5) })
	}
	if v := villagers.GetVillager("1"); v.ID != "1" {
		t.Fatalf("GetVillager(\"1\").ID = %q", v.ID)
	}
}

// Mutating a returned villager or page never changes stored state.
func TestReadsReturnCopies(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	townReady(cur, t)
	testing.SetRealm(testing.NewCodeRealm(fakeTown))
	id := villagers.MintFor(cross(cur), user("vc-owner"), 8, 3)
	v := villagers.GetVillager(id)
	keep := villagers.GetVillager(id)
	v.Loyalty = 99
	v.Traits[0] = 5
	v.Needs.Thirst = 1
	v.NeedsAt = -7
	v.ID = "x"
	if got := villagers.GetVillager(id); !sameVillager(got, keep) {
		t.Fatalf("mutating a GetVillager copy changed state: %s", showVillager(got))
	}

	idx, _ := strconv.Atoi(id)
	page := villagers.Villagers(idx-1, 1)
	if len(page) != 1 || page[0].ID != id {
		t.Fatalf("setup: page = %d entries", len(page))
	}
	page[0].Loyalty = 77
	page[0].Traits[1] = 0
	page[0].Needs.Energy = 0
	if got := villagers.GetVillager(id); !sameVillager(got, keep) {
		t.Fatalf("mutating a page changed state: %s", showVillager(got))
	}
	if again := villagers.Villagers(idx-1, 1); !sameVillager(again[0], keep) {
		t.Fatalf("mutating a page changed the next page: %s", showVillager(again[0]))
	}
}

// Pages clamp count to 1..50 and offset to >= 0, ordered by id.
func TestVillagersPagination(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	townReady(cur, t)
	testing.SetRealm(testing.NewCodeRealm(fakeTown))
	owner := user("vp-owner")
	for i := 0; villagers.Count() < 55 && i < 60; i++ {
		villagers.MintFor(cross(cur), owner, uint64(5000+i), 0)
	}
	n := villagers.Count()
	if n < 55 {
		t.Fatalf("setup: only %d villagers", n)
	}

	page := villagers.Villagers(0, 1000)
	if len(page) != 50 {
		t.Fatalf("Villagers(0, 1000) = %d entries, want 50", len(page))
	}
	for i := 0; i < len(page); i++ {
		if page[i].ID != strconv.Itoa(i+1) {
			t.Fatalf("page[%d].ID = %q, want %d", i, page[i].ID, i+1)
		}
	}
	if got := villagers.Villagers(0, 0); len(got) != 1 || got[0].ID != "1" {
		t.Fatalf("Villagers(0, 0) = %d entries, want 1", len(got))
	}
	if got := villagers.Villagers(0, -3); len(got) != 1 {
		t.Fatalf("Villagers(0, -3) = %d entries, want 1", len(got))
	}
	if got := villagers.Villagers(-5, 3); len(got) != 3 || got[0].ID != "1" || got[2].ID != "3" {
		t.Fatalf("Villagers(-5, 3) not clamped to offset 0")
	}
	if got := villagers.Villagers(n-2, 10); len(got) != 2 || got[0].ID != strconv.Itoa(n-1) || got[1].ID != strconv.Itoa(n) {
		t.Fatalf("Villagers(n-2, 10) = %d entries", len(got))
	}
	if got := villagers.Villagers(n, 10); len(got) != 0 {
		t.Fatalf("Villagers(n, 10) = %d entries, want 0", len(got))
	}
	if got := villagers.Villagers(n+100, 10); len(got) != 0 {
		t.Fatalf("Villagers(n+100, 10) = %d entries, want 0", len(got))
	}
	// ids 9 and 10 sort numerically (zero-padded keys), not as strings.
	if got := villagers.Villagers(8, 3); got[0].ID != "9" || got[1].ID != "10" || got[2].ID != "11" {
		t.Fatalf("Villagers(8, 3) ids = %s %s %s", got[0].ID, got[1].ID, got[2].ID)
	}
}

// Each trait's mods match the design table; two traits combine by MulBps.
func TestCombinedModsTable(t *testing.T) {
	names := []string{"NIGHT OWL", "LOUD", "CHARMING", "GRUMPY", "HARD WORKER", "BROKE", "CREATIVE", "CHEERFUL"}
	mods := [][3]int64{
		{10000, 10000, 5000},
		{15000, 10000, 10000},
		{10000, 7000, 10000},
		{10000, 15000, 10000},
		{10000, 10000, 7000},
		{12000, 10000, 10000},
		{10000, 8000, 12000},
		{9000, 9000, 10000},
	}
	if villagers.TraitCount != 8 {
		t.Fatalf("TraitCount = %d", villagers.TraitCount)
	}
	for i := 0; i < 8; i++ {
		if villagers.TraitName(i) != names[i] {
			t.Fatalf("TraitName(%d) = %q, want %q", i, villagers.TraitName(i), names[i])
		}
	}
	for _, i := range []int{-1, 8, 100} {
		if villagers.TraitName(i) != "" {
			t.Fatalf("TraitName(%d) = %q, want empty", i, villagers.TraitName(i))
		}
	}
	for a := 0; a < 8; a++ {
		for b := 0; b < 8; b++ {
			got := villagers.CombinedMods([2]int{a, b})
			want := townmath.TraitMods{
				ThirstBps: townmath.MulBps(mods[a][0], mods[b][0]),
				FunBps:    townmath.MulBps(mods[a][1], mods[b][1]),
				EnergyBps: townmath.MulBps(mods[a][2], mods[b][2]),
			}
			if got != want {
				t.Fatalf("CombinedMods(%d, %d) = %+v, want %+v", a, b, got, want)
			}
		}
	}
	// Out-of-range indexes count as 10000.
	for i := 0; i < 8; i++ {
		single := townmath.TraitMods{ThirstBps: mods[i][0], FunBps: mods[i][1], EnergyBps: mods[i][2]}
		if got := villagers.CombinedMods([2]int{i, 8}); got != single {
			t.Fatalf("CombinedMods(%d, 8) = %+v, want %+v", i, got, single)
		}
		if got := villagers.CombinedMods([2]int{-1, i}); got != single {
			t.Fatalf("CombinedMods(-1, %d) = %+v, want %+v", i, got, single)
		}
	}
	neutral := townmath.TraitMods{ThirstBps: 10000, FunBps: 10000, EnergyBps: 10000}
	if got := villagers.CombinedMods([2]int{-1, 9}); got != neutral {
		t.Fatalf("CombinedMods(-1, 9) = %+v, want neutral", got)
	}
}

// Every crossing function refuses attached coins, except the town-only calls
// made by the town itself (see the note in restricted.gno): the town's GNOT
// shop mints in the same transaction as the player's payment.
func TestRefuseCoinsEverywhere(cur realm, t *testing.T) {
	owner := user("vk-owner")
	bob := user("vk-bob")
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	townReady(cur, t)
	testing.SetRealm(testing.NewCodeRealm(fakeTown))
	id := villagers.MintFor(cross(cur), owner, 21, 0)
	coins := chain.NewCoins(chain.NewCoin("ugnot", 1000000))

	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	testing.SetOriginSend(coins)
	abortsContains(t, "takes no coins", func() { villagers.SetTown(cross(cur), fakeTown) })

	testing.SetRealm(testing.NewUserRealm(owner))
	testing.SetOriginSend(coins)
	abortsContains(t, "takes no coins", func() { villagers.TransferFrom(cross(cur), owner, bob, id) })
	abortsContains(t, "takes no coins", func() { villagers.Approve(cross(cur), bob, id) })
	abortsContains(t, "takes no coins", func() { villagers.SetApprovalForAll(cross(cur), bob, true) })
	// A user with coins is still refused by the town-only check.
	abortsContains(t, "villagers: town only", func() { villagers.MintFor(cross(cur), owner, 1, 0) })
	abortsContains(t, "villagers: town only", func() { villagers.ApplyRound(cross(cur), id, 1) })
	abortsContains(t, "villagers: town only", func() { villagers.ApplyDayOff(cross(cur), id, 1) })
	testing.SetOriginSend(chain.NewCoins())
	if villagers.OwnerOf(id) != owner {
		t.Fatalf("a refused call moved the villager to %s", villagers.OwnerOf(id))
	}
	// Neither refused approval took effect: bob still cannot move it.
	testing.SetRealm(testing.NewUserRealm(bob))
	abortsContains(t, "not token owner or approved", func() { villagers.TransferFrom(cross(cur), owner, bob, id) })

	// The town's own call in a paid transaction works (coins went to the town).
	testing.SetRealm(testing.NewCodeRealm(fakeTown))
	testing.SetOriginSend(coins)
	id2 := villagers.MintFor(cross(cur), owner, 22, 0)
	villagers.ApplyRound(cross(cur), id2, 1)
	testing.SetOriginSend(chain.NewCoins())
	if villagers.OwnerOf(id2) != owner {
		t.Fatalf("town mint in a paid tx: owner %s", villagers.OwnerOf(id2))
	}
}

// SetTown takes only a realm path. Checks run in the order admin, coins,
// empty, prefix, already set, so a bad prefix is refused even after the town
// was set and never changes it.
func TestSetTownRealmPath(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(user("vs-prefix-mallory")))
	abortsContains(t, "villagers: admin only", func() { villagers.SetTown(cross(cur), "gno.land/p/dev/x") })

	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	before := villagers.GetTown()
	testing.SetOriginSend(chain.NewCoins(chain.NewCoin("ugnot", 1)))
	abortsContains(t, "takes no coins", func() { villagers.SetTown(cross(cur), "gno.land/p/dev/x") })
	testing.SetOriginSend(chain.NewCoins())
	for _, p := range []string{"gno.land/p/dev/x", "gno.land/r", "gno.land/rx/dev", "r/dev/x", "x/gno.land/r/dev", "GNO.LAND/r/dev/x", " gno.land/r/dev/x"} {
		abortsContains(t, "villagers: town must be a realm path", func() { villagers.SetTown(cross(cur), p) })
	}
	if villagers.GetTown() != before {
		t.Fatalf("refused SetTown calls changed the town: %q -> %q", before, villagers.GetTown())
	}
	townReady(cur, t)
	// set now: a bad prefix still reports the prefix, a good one "already set"
	abortsContains(t, "villagers: town must be a realm path", func() { villagers.SetTown(cross(cur), "gno.land/p/dev/x") })
	abortsContains(t, "villagers: town already set", func() { villagers.SetTown(cross(cur), "gno.land/r/dev/x") })
	if villagers.GetTown() != fakeTown {
		t.Fatalf("GetTown = %q, want %q", villagers.GetTown(), fakeTown)
	}
}

// The restricted functions take hours 0..MaxHour only; a bad hour aborts
// before any write. Reads take any hour without overflow.
func TestBadHourRefused(cur realm, t *testing.T) {
	owner := user("vh-owner")
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	townReady(cur, t)
	if villagers.MaxHour != 1_000_000_000 {
		t.Fatalf("MaxHour = %d", villagers.MaxHour)
	}
	testing.SetRealm(testing.NewCodeRealm(fakeTown))
	id := villagers.MintFor(cross(cur), owner, 4242, 500)
	before := villagers.GetVillager(id)
	n := villagers.Count()
	const minInt64 = -9223372036854775808
	const maxInt64 = 9223372036854775807
	for _, h := range []int64{-1, minInt64, villagers.MaxHour + 1, maxInt64} {
		abortsContains(t, "villagers: bad hour", func() { villagers.MintFor(cross(cur), owner, 1, h) })
		abortsContains(t, "villagers: bad hour", func() { villagers.ApplyRound(cross(cur), id, h) })
		abortsContains(t, "villagers: bad hour", func() { villagers.ApplyDayOff(cross(cur), id, h) })
	}
	if villagers.Count() != n {
		t.Fatalf("refused mints changed the count: %d -> %d", n, villagers.Count())
	}
	if after := villagers.GetVillager(id); !sameVillager(before, after) {
		t.Fatalf("refused calls changed the villager: %s -> %s", showVillager(before), showVillager(after))
	}
	// The town check still comes first.
	testing.SetRealm(testing.NewUserRealm(owner))
	abortsContains(t, "villagers: town only", func() { villagers.MintFor(cross(cur), owner, 1, -1) })

	// Reads at extreme hours do not overflow: before NeedsAt is 0 hours,
	// far after is the 48-hour cap.
	mods := villagers.CombinedMods(before.Traits)
	if got := villagers.NeedsNow(id, minInt64); got != before.Needs {
		t.Fatalf("NeedsNow(min int64) = %+v, want %+v", got, before.Needs)
	}
	if got, want := villagers.NeedsNow(id, maxInt64), townmath.Decay(before.Needs, mods, 48); got != want {
		t.Fatalf("NeedsNow(max int64) = %+v, want %+v", got, want)
	}

	// The bounds themselves are accepted.
	testing.SetRealm(testing.NewCodeRealm(fakeTown))
	edge := villagers.MintFor(cross(cur), owner, 2, 0)
	villagers.ApplyRound(cross(cur), edge, villagers.MaxHour)
	villagers.ApplyDayOff(cross(cur), edge, villagers.MaxHour)
	if v := villagers.GetVillager(edge); v.NeedsAt != villagers.MaxHour {
		t.Fatalf("NeedsAt = %d after a call at MaxHour", v.NeedsAt)
	}
	top := villagers.GetVillager(villagers.MintFor(cross(cur), owner, 3, villagers.MaxHour))
	if top.NeedsAt != villagers.MaxHour {
		t.Fatalf("mint at MaxHour: NeedsAt %d", top.NeedsAt)
	}
}
