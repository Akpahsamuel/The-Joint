package town_test

import (
	"chain"
	"chain/banker"
	"testing"
	"time"

	"gno.land/p/tavern/townmath"
	town "gno.land/r/tavern/town"
	villagers "gno.land/r/tavern/villagers"
)

// Seasons, the frozen prize snapshot and the pub/farm pot split.
// Live boards are cleared when a season starts. Claims pay the frozen
// snapshot, so a new season waits until every rank that would pay is claimed.

// finishSeason freezes an active season (jumping to its end) and claims
// every rank that would pay, so StartSeason is allowed. SetRealm stays in
// this function for the calls it makes; it does not return a caller to the
// test.
func finishSeason(cur realm, t *testing.T) {
	t.Helper()
	s := town.GetSeason()
	if s.Number == 0 {
		return
	}
	if !s.Frozen {
		testing.SetRealm(testing.NewUserRealm(town.Admin()))
		ctx := testing.GetContext()
		if ctx.Time.Unix() < s.EndsAt {
			ctx.Time = time.Unix(s.EndsAt, 0)
			testing.SetContext(ctx)
		}
		town.FreezeSeason(cross(cur))
		s = town.GetSeason()
	}
	claimFrozen(cur, t, s)
}

func claimFrozen(cur realm, t *testing.T, s town.Season) {
	t.Helper()
	addr := chain.PackageAddress(townRealmPath)
	for i := 0; i < s.TopLen; i++ {
		if s.ClaimedPubs[i] {
			continue
		}
		amt := townmath.Payout(s.PubPotUgnot, i+1)
		if amt <= 0 {
			continue
		}
		if banker.NewReadonlyBanker().GetCoin(addr, "ugnot") < amt {
			testing.IssueCoins(addr, chain.NewCoins(chain.NewCoin("ugnot", amt)))
		}
		testing.SetRealm(testing.NewUserRealm(address(s.Top[i].Owner)))
		town.ClaimPrize(cross(cur))
	}
	for i := 0; i < s.FarmTopLen; i++ {
		if s.ClaimedFarms[i] {
			continue
		}
		amt := townmath.Payout(s.FarmPotUgnot, i+1)
		if amt <= 0 {
			continue
		}
		if banker.NewReadonlyBanker().GetCoin(addr, "ugnot") < amt {
			testing.IssueCoins(addr, chain.NewCoins(chain.NewCoin("ugnot", amt)))
		}
		testing.SetRealm(testing.NewUserRealm(address(s.FarmTop[i].Owner)))
		town.ClaimPrize(cross(cur))
	}
}

func TestFreezeBeforeEnd(cur realm, t *testing.T) {
	finishSeason(cur, t)
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
	town.StartSeason(cross(cur), 3600)
	ends := town.GetSeason().EndsAt
	abortsContains(t, "town: season not ended", func() { town.FreezeSeason(cross(cur)) })
	ctx := testing.GetContext()
	ctx.Time = time.Unix(ends-1, 0)
	testing.SetContext(ctx)
	abortsContains(t, "town: season not ended", func() { town.FreezeSeason(cross(cur)) })
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/other"))
	ctx = testing.GetContext()
	ctx.Time = time.Unix(ends, 0)
	testing.SetContext(ctx)
	abortsContains(t, "town: must be a direct user call", func() { town.FreezeSeason(cross(cur)) })
	testing.SetRealm(testing.NewUserRealm(user("season-anyone")))
	sendUgnot(1)
	abortsContains(t, "town: this function takes no coins", func() { town.FreezeSeason(cross(cur)) })
	noCoins()
	town.FreezeSeason(cross(cur))
	if !town.GetSeason().Frozen {
		t.Fatalf("freeze at EndsAt did not stick")
	}
	abortsContains(t, "town: season not ended", func() { town.FreezeSeason(cross(cur)) })
}

func TestFreezeSplitsPot(cur realm, t *testing.T) {
	finishSeason(cur, t)
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	prev := town.PubPotBps()
	town.SetPubPotBps(cross(cur), 6000)
	town.SetSecondsPerGameHour(cross(cur), 60)
	town.StartSeason(cross(cur), 600)
	o := user("season-split")
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Split Inn")
	sendUgnot(town.PriceNeonUgnot)
	town.BuyItem(cross(cur), town.ItemNeon)
	noCoins()
	pot := town.PotNow()
	if pot <= 0 {
		t.Fatalf("pot %d", pot)
	}
	ends := town.GetSeason().EndsAt
	ctx := testing.GetContext()
	ctx.Time = time.Unix(ends, 0)
	testing.SetContext(ctx)
	testing.SetRealm(testing.NewUserRealm(user("season-freezer")))
	town.FreezeSeason(cross(cur))
	s := town.GetSeason()
	pub := townmath.MulBps(pot, 6000)
	if !s.Frozen || s.PotUgnot != pot || s.PubPotUgnot != pub || s.FarmPotUgnot != pot-pub {
		t.Fatalf("split pot %d -> %+v, want pub %d farm %d", pot, s, pub, pot-pub)
	}
	if town.PotNow() != 0 {
		t.Fatalf("live pot %d after freeze", town.PotNow())
	}
	// sales after a freeze feed the next pot and do not change the snapshot
	testing.SetRealm(testing.NewUserRealm(o))
	sendUgnot(town.PriceNeonUgnot)
	abortsContains(t, "town: already has neon", func() { town.BuyItem(cross(cur), town.ItemNeon) })
	sendUgnot(town.PriceFloorUgnot)
	town.BuyItem(cross(cur), town.ItemFloor)
	noCoins()
	if town.PotNow() <= 0 || town.GetSeason().PotUgnot != pot {
		t.Fatalf("post-freeze pot live %d snapshot %d", town.PotNow(), town.GetSeason().PotUgnot)
	}
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetPubPotBps(cross(cur), prev)
}

func TestClaimNonWinner(cur realm, t *testing.T) {
	finishSeason(cur, t)
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
	town.StartSeason(cross(cur), 60)
	ctx := testing.GetContext()
	ctx.Time = time.Unix(town.GetSeason().EndsAt, 0)
	testing.SetContext(ctx)
	town.FreezeSeason(cross(cur))
	testing.SetRealm(testing.NewUserRealm(user("season-loser")))
	abortsContains(t, "town: not a winner", func() { town.ClaimPrize(cross(cur)) })
	sendUgnot(1)
	abortsContains(t, "town: this function takes no coins", func() { town.ClaimPrize(cross(cur)) })
	noCoins()
}

func TestClaimTwice(cur realm, t *testing.T) {
	o := user("season-twice")
	finishSeason(cur, t)
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 3600)
	town.SetPubPotBps(cross(cur), 6000)
	if town.GetParams().PotBps == 0 {
		town.SetPotBps(cross(cur), 7000)
	}
	town.StartSeason(cross(cur), 3600)
	h := town.CurrentGameHour()
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Twice Prize")
	sendUgnot(town.PriceNeonUgnot)
	town.BuyItem(cross(cur), town.ItemNeon)
	noCoins()
	setHour(h + 1)
	town.Settle(cross(cur), o.String())
	if _, ok := inTop(o); !ok {
		t.Fatalf("winner not on the board")
	}
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.FreezeSeason(cross(cur))
	abortsContains(t, "town: unclaimed prizes", func() { town.StartSeason(cross(cur), 3600) })
	s := town.GetSeason()
	rank := -1
	for i := 0; i < s.TopLen; i++ {
		if s.Top[i].Owner == o.String() {
			rank = i
		}
	}
	if rank < 0 {
		t.Fatalf("snapshot missed %s", o)
	}
	amt := townmath.Payout(s.PubPotUgnot, rank+1)
	if amt <= 0 {
		t.Fatalf("payout %d from pub pot %d", amt, s.PubPotUgnot)
	}
	if ugnotOf(realmAddr()) < amt {
		testing.IssueCoins(realmAddr(), chain.NewCoins(chain.NewCoin("ugnot", amt)))
	}
	testing.SetRealm(testing.NewUserRealm(o))
	town.ClaimPrize(cross(cur))
	if !town.GetSeason().ClaimedPubs[rank] {
		t.Fatalf("claim did not mark rank %d", rank)
	}
	abortsContains(t, "town: already claimed", func() { town.ClaimPrize(cross(cur)) })
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestClaimBeforeFreeze(cur realm, t *testing.T) {
	finishSeason(cur, t)
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.StartSeason(cross(cur), 3600)
	testing.SetRealm(testing.NewUserRealm(user("season-early")))
	abortsContains(t, "town: season not frozen", func() { town.ClaimPrize(cross(cur)) })
}

func TestClaimMarksBeforeSend(cur realm, t *testing.T) {
	o := user("season-mark")
	finishSeason(cur, t)
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 3600)
	if town.GetParams().PotBps == 0 {
		town.SetPotBps(cross(cur), 7000)
	}
	town.StartSeason(cross(cur), 3600)
	h := town.CurrentGameHour()
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	villagersReady(cur, t)
	testing.SetRealm(testing.NewUserRealm(o))
	town.CreateTavern(cross(cur), "Mark Prize")
	// Floor once, then packs, and never IssueCoins: the prize has to exceed
	// whatever ugnot the realm already holds so a short balance is real.
	sendUgnot(town.PriceFloorUgnot)
	town.BuyItem(cross(cur), town.ItemFloor)
	noCoins()
	setHour(h + 1)
	town.Settle(cross(cur), o.String())
	for i := 0; i < 40; i++ {
		prize := townmath.Payout(townmath.MulBps(town.PotNow(), town.PubPotBps()), 1)
		if prize > ugnotOf(realmAddr()) {
			break
		}
		sendUgnot(town.PricePackUgnot)
		town.BuyItem(cross(cur), town.ItemPack)
		noCoins()
	}
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.FreezeSeason(cross(cur))
	s := town.GetSeason()
	rank := -1
	for i := 0; i < s.TopLen; i++ {
		if s.Top[i].Owner == o.String() {
			rank = i
		}
	}
	if rank < 0 {
		t.Fatalf("snapshot missed the pub")
	}
	amt := townmath.Payout(s.PubPotUgnot, rank+1)
	if amt <= 0 {
		t.Fatalf("nothing to claim from pot %d", s.PubPotUgnot)
	}
	if ugnotOf(realmAddr()) >= amt {
		t.Fatalf("setup: realm already holds %d, prize is %d", ugnotOf(realmAddr()), amt)
	}
	testing.SetRealm(testing.NewUserRealm(o))
	abortsContains(t, "town: insufficient realm balance", func() { town.ClaimPrize(cross(cur)) })
	if town.GetSeason().ClaimedPubs[rank] {
		t.Fatalf("failed claim marked rank %d", rank)
	}
	testing.IssueCoins(realmAddr(), chain.NewCoins(chain.NewCoin("ugnot", amt)))
	before := ugnotOf(o)
	town.ClaimPrize(cross(cur))
	if !town.GetSeason().ClaimedPubs[rank] {
		t.Fatalf("claim was not marked")
	}
	if ugnotOf(o) != before+amt {
		t.Fatalf("winner balance %d, want %d", ugnotOf(o), before+amt)
	}
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.SetSecondsPerGameHour(cross(cur), 60)
}

func TestSeasonResetZerosBoards(cur realm, t *testing.T) {
	// The previous test may have left a frozen season with unpaid prizes.
	// Claiming them is finishSeason. Boards then clear on the next start.
	finishSeason(cur, t)
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	town.StartSeason(cross(cur), 120)
	if len(town.Top()) != 0 || len(town.TopFarms()) != 0 {
		t.Fatalf("after start pubs %v farms %v", town.Top(), town.TopFarms())
	}
	s := town.GetSeason()
	if s.Frozen || s.Number == 0 || s.TopLen != 0 || s.FarmTopLen != 0 {
		t.Fatalf("season after start: %+v", s)
	}
}

func TestPubPotBpsBounds(cur realm, t *testing.T) {
	if town.PubPotBps() < town.MinPubPotBps || town.PubPotBps() > town.MaxPubPotBps {
		t.Fatalf("default pub pot bps %d", town.PubPotBps())
	}
	before := town.PubPotBps()
	testing.SetRealm(testing.NewUserRealm(user("bps-mallory")))
	abortsContains(t, "town: admin only", func() { town.SetPubPotBps(cross(cur), 5000) })
	testing.SetRealm(testing.NewUserRealm(town.Admin()))
	sendUgnot(1)
	abortsContains(t, "town: this function takes no coins", func() { town.SetPubPotBps(cross(cur), 5000) })
	noCoins()
	for _, b := range []int64{3999, 8001, -1, 0, 10000} {
		abortsContains(t, "town: pub pot bps", func() { town.SetPubPotBps(cross(cur), b) })
	}
	if town.PubPotBps() != before {
		t.Fatalf("bps changed after rejects: %d", town.PubPotBps())
	}
	town.SetPubPotBps(cross(cur), town.MinPubPotBps)
	town.SetPubPotBps(cross(cur), town.MaxPubPotBps)
	if town.PubPotBps() != town.MaxPubPotBps {
		t.Fatalf("max bps not stored")
	}
	town.SetPubPotBps(cross(cur), 6000)
	if town.PubPotBps() != 6000 {
		t.Fatalf("bps not restored")
	}
}

// inFarmTop returns the farm-board score of owner.
func inFarmTop(owner address) (int64, bool) {
	top := town.TopFarms()
	for i := 0; i < len(top); i++ {
		if top[i].Owner == owner.String() {
			return top[i].Score, true
		}
	}
	return 0, false
}

func dig(i int) string {
	return string([]byte{byte('0' + i)})
}
