package town

import "gno.land/p/tavern/townmath"

// Town market: one supply counter per good. Prices come from the supply
// level (townmath.PriceFromSupply). Buying from the town draws its supply
// down, which raises the price; harvests and sales to the town raise it;
// every touch drifts supply back toward half the target
// (townmath.DriftSupply, at most 48 hours per touch).
//
// The Town Farm is the realm's own trader: pubs buy from it at
// TownFarmSellBps of the market price and farms sell grain and hops to it at
// TownFarmBuyBps, within daily limits per player and for the whole town.
// A trade over a limit is refused whole (all or nothing).

// Bounds for town purchases and inventory.
const (
	MinBuyQty int64 = 1
	MaxBuyQty int64 = 100
	MaxInv    int64 = 1000 // per good, per tavern
	numGoods        = 4
)

// Town Farm prices and daily limits (placeholders, tunable before the final
// deploy). The bps are fixed here and never taken from a caller.
const (
	TownFarmSellBps int64 = 13000 // pubs pay 130% of the market price
	TownFarmBuyBps  int64 = 7000  // farms get 70% of the market price
	// units the Town Farm sells to pubs per game day (halved on a shortage day)
	TownFarmDailySellGlobal int64 = 300
	// units the Town Farm buys from farms per game day
	TownFarmDailyBuyGlobal int64 = 600
	// units one business may trade with the Town Farm per game day, per direction
	TownFarmDailyPerPlayer int64 = 60
)

var (
	goodBaseCg = [numGoods]int64{600, 200, 350, 1100}   // ale, grain, hops, mead
	goodTarget = [numGoods]int64{2000, 3000, 1500, 800} // supply target
	townSupply = [numGoods]int64{1000, 1500, 750, 400}  // starts at target/2 (neutral)
	marketHour int64                                    // game hour of the last stored drift
)

// GoodPriceCg returns the current town market price of one unit of good in
// centigold, from the supply alone (a shortage cuts farm yield and the Town
// Farm's sales instead; the price rises because supply falls). Read-only.
func GoodPriceCg(good int) int64 {
	assertGood(good)
	return townmath.PriceFromSupply(goodBaseCg[good], townmath.SupplyBps(supplyNow(good), goodTarget[good]))
}

// MarketSupply returns the current town supply counter of good, including
// drift since the last touch. Read-only.
func MarketSupply(good int) int64 {
	assertGood(good)
	return supplyNow(good)
}

// BuyGood buys qty (1 to 100) units of good from the Town Farm for
// qty * townmath.TownFarmSellCg(GoodPriceCg(good), TownFarmSellBps) gold.
// Pubs only, within the daily limits (TownFarmDailyPerPlayer for the pub,
// TownFarmDailySellGlobal for the town, halved on a shortage day).
// Direct user call only.
func BuyGood(cur realm, good int, qty int64) {
	buyGood(userActor(cur), good, qty)
}

// buyGood is the game rule behind BuyGood, for the caller actor.
func buyGood(actor address, good int, qty int64) {
	assertNotPaused()
	assertGood(good)
	assertQty(qty)
	t := mustTavern(actor.String())
	assertPub(t)
	settleTavern(t)
	if t.Inv[good]+qty > MaxInv {
		panic("town: inventory full (max 1000 per good)")
	}
	day := CurrentGameHour() / 24
	_, soldToday, _ := TownFarmToday()
	limit := TownFarmDailySellGlobal
	if EventOnDay(day).Kind == townmath.EventShortage {
		limit /= 2
	}
	assertTownFarmRoom(qty, playerTFUsed(t, day, t.TFBought), limit, soldToday)
	cost := qty * townmath.TownFarmSellCg(GoodPriceCg(good), TownFarmSellBps)
	if cost > t.GoldCg {
		panic("town: not enough gold")
	}
	rollTownFarmDay(t, day)
	t.GoldCg -= cost
	goldDestroyedCg += cost
	t.ProfitTodayCg -= cost
	t.SeasonProfitCg -= cost
	t.Inv[good] += qty
	t.TFBought += qty
	tfSoldGlobal += qty
	townSupply[good] -= qty
	if townSupply[good] < 0 {
		townSupply[good] = 0
	}
}

// SellGood sells qty (1 to 100) units of grain or hops from the caller's
// farm to the Town Farm for qty * townmath.TownFarmBuyCg(GoodPriceCg(good),
// TownFarmBuyBps) gold. Farms only, within the daily limits
// (TownFarmDailyPerPlayer for the farm, TownFarmDailyBuyGlobal for the
// town). The farm is settled first, so the stock includes the harvest so
// far. Direct user call only.
func SellGood(cur realm, good int, qty int64) {
	sellGood(userActor(cur), good, qty)
}

// sellGood is the game rule behind SellGood, for the caller actor.
func sellGood(actor address, good int, qty int64) {
	assertNotPaused()
	assertGood(good)
	if good != GoodGrain && good != GoodHops {
		panic("town: the town farm buys only grain and hops")
	}
	assertQty(qty)
	t := mustTavern(actor.String())
	assertFarm(t)
	settleFarm(t)
	if t.Inv[good] < qty {
		panic("town: not enough stock")
	}
	day := CurrentGameHour() / 24
	_, _, boughtToday := TownFarmToday()
	assertTownFarmRoom(qty, playerTFUsed(t, day, t.TFSold), TownFarmDailyBuyGlobal, boughtToday)
	pay := qty * townmath.TownFarmBuyCg(GoodPriceCg(good), TownFarmBuyBps)
	rollTownFarmDay(t, day)
	t.GoldCg += pay
	goldCreatedCg += pay
	t.Inv[good] -= qty
	t.TFSold += qty
	tfBoughtGlobal += qty
	raiseSupply(good, qty)
}

// TownFarmToday returns the current game day and the units the Town Farm
// sold to pubs and bought from farms on it (0 and 0 before the day's first
// trade). Read-only.
func TownFarmToday() (day, soldGlobal, boughtGlobal int64) {
	day = CurrentGameHour() / 24
	if tfDay != day {
		return day, 0, 0
	}
	return day, tfSoldGlobal, tfBoughtGlobal
}

// playerTFUsed is used (TFSold or TFBought of t) if t's counters are of day,
// else 0.
func playerTFUsed(t *Tavern, day, used int64) int64 {
	if t.TFDay != day {
		return 0
	}
	return used
}

// assertTownFarmRoom aborts unless all of qty fits both the player's daily
// limit (used so far today) and the town's (globalUsed of globalLimit).
func assertTownFarmRoom(qty, used, globalLimit, globalUsed int64) {
	if townmath.Capped(qty, TownFarmDailyPerPlayer, used) < qty ||
		townmath.Capped(qty, globalLimit, globalUsed) < qty {
		panic("town: town farm limit reached")
	}
}

// rollTownFarmDay resets the player's and the town's Town Farm counters if
// they are of another day than day. Call it only after every check passed.
func rollTownFarmDay(t *Tavern, day int64) {
	if t.TFDay != day {
		t.TFDay = day
		t.TFSold = 0
		t.TFBought = 0
	}
	if tfDay != day {
		tfDay = day
		tfSoldGlobal = 0
		tfBoughtGlobal = 0
	}
}

func assertQty(qty int64) {
	if qty < MinBuyQty || qty > MaxBuyQty {
		panic("town: quantity must be 1 to 100")
	}
}

// raiseSupply adds n units to the town supply of good, never above the
// good's target. Call it after touchMarket so the drift is stored first.
func raiseSupply(good int, n int64) {
	if n <= 0 {
		return
	}
	s := townSupply[good] + n // both bounded (n <= 100 or a harvest), no wrap
	if s > goodTarget[good] {
		s = goodTarget[good]
	}
	townSupply[good] = s
}

func assertGood(good int) {
	if good < 0 || good >= numGoods {
		panic("town: unknown good")
	}
}

// supplyNow is the stored supply drifted to the current hour (not stored).
func supplyNow(good int) int64 {
	d := CurrentGameHour() - marketHour
	if d <= 0 {
		return townSupply[good]
	}
	return townmath.DriftSupply(townSupply[good], goodTarget[good], d)
}

// touchMarket stores the drift up to the current hour. A clock behind the
// last touch changes nothing.
func touchMarket() {
	now := CurrentGameHour()
	d := now - marketHour
	if d <= 0 {
		return
	}
	for g := 0; g < numGoods; g++ {
		townSupply[g] = townmath.DriftSupply(townSupply[g], goodTarget[g], d)
	}
	marketHour = now
}
