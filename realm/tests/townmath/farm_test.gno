package townmath_test

import (
	"testing"

	"gno.land/p/tavern/townmath"
)

func TestHarvest(t *testing.T) {
	g := townmath.CropGrain
	h := townmath.CropHops

	made, after := townmath.Harvest(2, g, 10, 0, 1000, 10000)
	eq(t, "2 plots grain 10h made", made, 60)
	eq(t, "2 plots grain 10h after", after, 60)

	made, _ = townmath.Harvest(2, g, 10, 0, 1000, 5000)
	eq(t, "yield 5000", made, 30)

	made, after = townmath.Harvest(2, g, 10, 990, 1000, 10000)
	eq(t, "near cap made", made, 10)
	eq(t, "near cap after", after, 1000)

	made, after = townmath.Harvest(2, g, 10, 2000, 1000, 10000)
	eq(t, "over cap made", made, 0)
	eq(t, "over cap after", after, 2000)

	made, _ = townmath.Harvest(1, g, 100, 0, 1000, 10000)
	eq(t, "hours 100 as 24", made, 72)

	made, _ = townmath.Harvest(1, h, 5, 0, 1000, 10000)
	eq(t, "hops 5h", made, 10)

	made, after = townmath.Harvest(0, g, 10, 5, 1000, 10000)
	eq(t, "plots 0 made", made, 0)
	eq(t, "plots 0 after", after, 5)
	made, _ = townmath.Harvest(-3, g, 10, 0, 1000, 10000)
	eq(t, "plots -3", made, 0)
	made, _ = townmath.Harvest(2, 9, 10, 0, 1000, 10000)
	eq(t, "crop 9", made, 0)
	made, _ = townmath.Harvest(2, -1, 10, 0, 1000, 10000)
	eq(t, "crop -1", made, 0)

	made, _ = townmath.Harvest(1, g, 10, 0, 1000, 99999)
	eq(t, "yield 99999 as 20000", made, 60)
	made, _ = townmath.Harvest(1, g, 10, 0, 1000, -500)
	eq(t, "negative yield", made, 0)
}

func TestHarvestPlotsClampedAndOverflowSafe(t *testing.T) {
	g := townmath.CropGrain
	// 50 plots is the cap: 50 * 3 * 24 = 3600.
	made, after := townmath.Harvest(1<<60, g, 24, 0, 1<<62, 10000)
	eq(t, "plots 1<<60 made", made, 3600)
	eq(t, "plots 1<<60 after", after, 3600)
	made, _ = townmath.Harvest(50, g, 24, 0, 1<<62, 10000)
	eq(t, "plots 50", made, 3600)
	made, _ = townmath.Harvest(51, g, 24, 0, 1<<62, 10000)
	eq(t, "plots 51 as 50", made, 3600)
	// Huge stock and cap values must not wrap.
	made, after = townmath.Harvest(1<<60, g, 1<<60, 1<<62, 1<<62, 20000)
	eq(t, "full huge made", made, 0)
	eq(t, "full huge after", after, 1<<62)
}

func TestHarvestSafeEdges(t *testing.T) {
	g := townmath.CropGrain
	made, after := townmath.Harvest(2, g, 10, 0, -50, 10000)
	eq(t, "negative cap made", made, 0)
	eq(t, "negative cap after", after, 0)

	// Extreme negative caps must not wrap when stock is positive.
	made, after = townmath.Harvest(2, g, 10, 5, -(1 << 62), 10000)
	eq(t, "huge negative cap made", made, 0)
	eq(t, "huge negative cap after", after, 5)
	made, after = townmath.Harvest(2, g, 10, 5, -9223372036854775807, 10000)
	eq(t, "min-ish cap made", made, 0)
	eq(t, "min-ish cap after", after, 5)
	made, after = townmath.Harvest(2, g, 10, 9223372036854775807, -9223372036854775807, 10000)
	eq(t, "max stock min-ish cap made", made, 0)
	eq(t, "max stock min-ish cap after", after, 9223372036854775807)

	made, after = townmath.Harvest(2, g, -5, 7, 1000, 10000)
	eq(t, "negative hours made", made, 0)
	eq(t, "negative hours after", after, 7)

	made, after = townmath.Harvest(2, g, 10, -20, 1000, 10000)
	eq(t, "negative stock made", made, 60)
	eq(t, "negative stock after", after, 60)
}

func TestTownFarmPrices(t *testing.T) {
	eq(t, "sell 13000", townmath.TownFarmSellCg(200, 13000), 260)
	eq(t, "buy 7000", townmath.TownFarmBuyCg(200, 7000), 140)
	eq(t, "buy 3 at 7000", townmath.TownFarmBuyCg(3, 7000), 2)
	eq(t, "buy 1 at 7000", townmath.TownFarmBuyCg(1, 7000), 1)
	eq(t, "sell market 0", townmath.TownFarmSellCg(0, 13000), 1)
	eq(t, "sell market -5", townmath.TownFarmSellCg(-5, 13000), 1)
	eq(t, "buy market 0", townmath.TownFarmBuyCg(0, 7000), 1)
	eq(t, "buy market -5", townmath.TownFarmBuyCg(-5, 7000), 1)
	eq(t, "sell 5000 as 10000", townmath.TownFarmSellCg(200, 5000), 200)
	eq(t, "sell 99999 as 30000", townmath.TownFarmSellCg(200, 99999), 600)
	eq(t, "buy 50000 as 10000", townmath.TownFarmBuyCg(200, 50000), 200)
	eq(t, "buy 10 as 1000", townmath.TownFarmBuyCg(200, 10), 20)
}

func TestCapped(t *testing.T) {
	eq(t, "(50,100,30)", townmath.Capped(50, 100, 30), 50)
	eq(t, "(50,100,80)", townmath.Capped(50, 100, 80), 20)
	eq(t, "(50,100,100)", townmath.Capped(50, 100, 100), 0)
	eq(t, "(50,100,120)", townmath.Capped(50, 100, 120), 0)
	eq(t, "(-5,100,0)", townmath.Capped(-5, 100, 0), 0)
	eq(t, "(0,100,0)", townmath.Capped(0, 100, 0), 0)
	eq(t, "(50,-10,0)", townmath.Capped(50, -10, 0), 0)
	// Extreme opposite-sign inputs must not wrap.
	eq(t, "max limit, negative used", townmath.Capped(50, 9223372036854775807, -5), 50)
	eq(t, "negative limit, positive used", townmath.Capped(50, -9223372036854775807, 5), 0)
	eq(t, "max limit, min-ish used", townmath.Capped(50, 9223372036854775807, -9223372036854775807), 50)
}

func TestAd(t *testing.T) {
	eq(t, "weight 0", townmath.AdWeightBps(0), 10000)
	eq(t, "weight 1", townmath.AdWeightBps(1), 10500)
	eq(t, "weight 5", townmath.AdWeightBps(5), 12500)
	eq(t, "weight 9", townmath.AdWeightBps(9), 12500)
	eq(t, "weight -1", townmath.AdWeightBps(-1), 10000)

	eq(t, "cost (2,6)", townmath.AdCostCg(2, 6), 1200)
	eq(t, "cost (0,6)", townmath.AdCostCg(0, 6), 0)
	eq(t, "cost (1,100)", townmath.AdCostCg(1, 100), 2400)
	eq(t, "cost (9,1)", townmath.AdCostCg(9, 1), 500)
	eq(t, "cost (-2,6)", townmath.AdCostCg(-2, 6), 0)
	eq(t, "cost (2,-6)", townmath.AdCostCg(2, -6), 0)
	eq(t, "max ad hours", townmath.MaxAdHours, 24)
}
