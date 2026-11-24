package town

import "gno.land/p/tavern/townmath"

// Town market: one supply counter per good. Prices come from the supply
// level (townmath.PriceFromSupply). Buying from the town draws its supply
// down, which raises the price; every touch drifts supply back toward half
// the target (townmath.DriftSupply, at most 48 hours per touch).

// Bounds for town purchases and inventory.
const (
	MinBuyQty int64 = 1
	MaxBuyQty int64 = 100
	MaxInv    int64 = 1000 // per good, per tavern
	numGoods        = 4
)

var (
	goodBaseCg = [numGoods]int64{600, 200, 350, 1100}   // ale, grain, hops, mead
	goodTarget = [numGoods]int64{2000, 3000, 1500, 800} // supply target
	townSupply = [numGoods]int64{1000, 1500, 750, 400}  // starts at target/2 (neutral)
	marketHour int64                                    // game hour of the last stored drift
)

// GoodPriceCg returns the current town price of one unit of good in
// centigold. Grain costs GrainMulBps more on a shortage day. Read-only.
func GoodPriceCg(good int) int64 {
	assertGood(good)
	p := townmath.PriceFromSupply(goodBaseCg[good], townmath.SupplyBps(supplyNow(good), goodTarget[good]))
	if good == GoodGrain {
		if m := EventToday().GrainMulBps; m > 0 {
			p = townmath.MulBps(p, m)
		}
	}
	return p
}

// MarketSupply returns the current town supply counter of good, including
// drift since the last touch. Read-only.
func MarketSupply(good int) int64 {
	assertGood(good)
	return supplyNow(good)
}

// BuyGood buys qty (1 to 100) units of good from the town for
// qty * GoodPriceCg(good) gold. Direct user call only.
func BuyGood(cur realm, good int, qty int64) {
	buyGood(userActor(cur), good, qty)
}

// buyGood is the game rule behind BuyGood, for the caller actor.
func buyGood(actor address, good int, qty int64) {
	assertNotPaused()
	assertGood(good)
	if qty < MinBuyQty || qty > MaxBuyQty {
		panic("town: quantity must be 1 to 100")
	}
	t := mustTavern(actor.String())
	assertPub(t)
	settleTavern(t)
	if t.Inv[good]+qty > MaxInv {
		panic("town: inventory full (max 1000 per good)")
	}
	cost := qty * GoodPriceCg(good)
	if cost > t.GoldCg {
		panic("town: not enough gold")
	}
	t.GoldCg -= cost
	t.ProfitTodayCg -= cost
	t.SeasonProfitCg -= cost
	t.Inv[good] += qty
	townSupply[good] -= qty
	if townSupply[good] < 0 {
		townSupply[good] = 0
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
