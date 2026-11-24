package townmath_test

import (
	"testing"

	"gno.land/p/tavern/townmath"
)

func TestSettleHourDemandMatchesHour(t *testing.T) {
	in := baseIn()
	a := townmath.SettleHourDemand(in, 18)
	b := townmath.SettleHour(20, in)
	eq(t, "Served", a.Served, b.Served)
	eq(t, "UnservedStock", a.UnservedStock, b.UnservedStock)
	eq(t, "RevenueCg", a.RevenueCg, b.RevenueCg)
	eq(t, "RepDelta", a.RepDelta, b.RepDelta)
	eq(t, "StockLeft", a.StockLeft, b.StockLeft)
	eq(t, "RepAfter", a.RepAfter, b.RepAfter)
	eq(t, "HoursApplied", a.HoursApplied, b.HoursApplied)
	// Pin the shared values too, so both sides cannot drift together.
	eq(t, "Served pinned", a.Served, 10)
	eq(t, "RevenueCg pinned", a.RevenueCg, 6000)
	eq(t, "RepDelta pinned", a.RepDelta, 2)
}

func TestSettleHourDemandLow(t *testing.T) {
	out := townmath.SettleHourDemand(baseIn(), 4)
	eq(t, "Served", out.Served, 4)
	eq(t, "UnservedStock", out.UnservedStock, 0)
	eq(t, "RevenueCg", out.RevenueCg, 2400)
	eq(t, "RepDelta", out.RepDelta, 0)
	eq(t, "StockLeft", out.StockLeft, 96)
	eq(t, "RepAfter", out.RepAfter, 360)
	eq(t, "HoursApplied", out.HoursApplied, 1)
}

func TestSettleHourDemandZeroAndNegative(t *testing.T) {
	for _, d := range []int64{0, -7} {
		out := townmath.SettleHourDemand(baseIn(), d)
		eq(t, "Served", out.Served, 0)
		eq(t, "UnservedStock", out.UnservedStock, 0)
		eq(t, "RevenueCg", out.RevenueCg, 0)
		eq(t, "RepDelta", out.RepDelta, 0)
		eq(t, "StockLeft", out.StockLeft, 100)
		eq(t, "RepAfter", out.RepAfter, 360)
	}
}

func TestSettleHourDemandStockLimited(t *testing.T) {
	in := baseIn()
	in.Stock = 4
	out := townmath.SettleHourDemand(in, 18)
	eq(t, "Served", out.Served, 4)
	eq(t, "UnservedStock", out.UnservedStock, 6)
	eq(t, "RevenueCg", out.RevenueCg, 2400)
	eq(t, "RepDelta", out.RepDelta, -4)
	eq(t, "StockLeft", out.StockLeft, 0)
}

func TestSettleHourDemandHuge(t *testing.T) {
	// A huge demand is capped by seats*2 without overflow.
	out := townmath.SettleHourDemand(baseIn(), 1<<62)
	eq(t, "Served", out.Served, 10)
	eq(t, "UnservedStock", out.UnservedStock, 0)
	eq(t, "RevenueCg", out.RevenueCg, 6000)
	// Demand ignores the regular bonus and event multipliers: it is final.
	in := baseIn()
	in.EventBps = 20000
	in.StaffBps = 20000
	in.RegularBonus = 50
	out = townmath.SettleHourDemand(in, 3)
	eq(t, "Served given demand", out.Served, 3)
}

func TestSettleRangeDemandTwoHours(t *testing.T) {
	out := townmath.SettleRangeDemand([]int64{18, 16}, baseIn())
	eq(t, "Served", out.Served, 20)
	eq(t, "UnservedStock", out.UnservedStock, 0)
	eq(t, "RevenueCg", out.RevenueCg, 12000)
	eq(t, "RepDelta", out.RepDelta, 4)
	eq(t, "StockLeft", out.StockLeft, 80)
	eq(t, "RepAfter", out.RepAfter, 364)
	eq(t, "HoursApplied", out.HoursApplied, 2)
}

func TestSettleRangeDemandCap(t *testing.T) {
	d := make([]int64, 30)
	for i := range d {
		d[i] = 10
	}
	out := townmath.SettleRangeDemand(d, baseIn())
	eq(t, "HoursApplied", out.HoursApplied, 24)
	// Stock 100 at 10 per hour runs out after 10 hours; the other 14 miss 10 each.
	eq(t, "Served", out.Served, 100)
	eq(t, "RevenueCg", out.RevenueCg, 60000)
	eq(t, "StockLeft", out.StockLeft, 0)
	eq(t, "UnservedStock", out.UnservedStock, 140)
	// Hours 1-10 give +2 each (+20); hours 11-24 give 14 * -8 (-112).
	eq(t, "RepDelta", out.RepDelta, -92)
	eq(t, "RepAfter", out.RepAfter, 268)
}

func TestSettleRangeDemandEmpty(t *testing.T) {
	out := townmath.SettleRangeDemand([]int64{}, baseIn())
	eq(t, "Served", out.Served, 0)
	eq(t, "UnservedStock", out.UnservedStock, 0)
	eq(t, "RevenueCg", out.RevenueCg, 0)
	eq(t, "RepDelta", out.RepDelta, 0)
	eq(t, "StockLeft", out.StockLeft, 100)
	eq(t, "RepAfter", out.RepAfter, 360)
	eq(t, "HoursApplied", out.HoursApplied, 0)
}

func TestSettleRangeDemandNilAndNegative(t *testing.T) {
	out := townmath.SettleRangeDemand(nil, baseIn())
	eq(t, "nil StockLeft", out.StockLeft, 100)
	eq(t, "nil RepAfter", out.RepAfter, 360)
	eq(t, "nil HoursApplied", out.HoursApplied, 0)

	// A negative entry counts as zero customers but still uses one hour.
	out = townmath.SettleRangeDemand([]int64{-5, 18, -1 << 62}, baseIn())
	eq(t, "neg Served", out.Served, 10)
	eq(t, "neg RevenueCg", out.RevenueCg, 6000)
	eq(t, "neg StockLeft", out.StockLeft, 90)
	eq(t, "neg RepAfter", out.RepAfter, 362)
	eq(t, "neg HoursApplied", out.HoursApplied, 3)
}
