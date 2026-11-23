package townmath_test

import (
	"testing"

	"gno.land/p/tavern/townmath"
)

func baseIn() townmath.SettleIn {
	return townmath.SettleIn{
		PriceCg: 600, MarketCg: 600, Rep: 360, Stock: 100, Seats: 5,
		EventBps: 10000, StaffBps: 10000, RegularBonus: 0,
	}
}

func TestSettleHourFullStock(t *testing.T) {
	out := townmath.SettleHour(20, baseIn())
	eq(t, "Served", out.Served, 10)
	eq(t, "UnservedStock", out.UnservedStock, 0)
	eq(t, "RevenueCg", out.RevenueCg, 6000)
	eq(t, "RepDelta", out.RepDelta, 2)
	eq(t, "StockLeft", out.StockLeft, 90)
	eq(t, "RepAfter", out.RepAfter, 362)
	eq(t, "HoursApplied", out.HoursApplied, 1)
}

func TestSettleHourStockLimited(t *testing.T) {
	in := baseIn()
	in.Stock = 4
	out := townmath.SettleHour(20, in)
	eq(t, "Served", out.Served, 4)
	eq(t, "UnservedStock", out.UnservedStock, 6)
	eq(t, "RevenueCg", out.RevenueCg, 2400)
	eq(t, "RepDelta", out.RepDelta, -4)
	eq(t, "StockLeft", out.StockLeft, 0)
}

func TestSettleHourNoStock(t *testing.T) {
	in := baseIn()
	in.Stock = 0
	out := townmath.SettleHour(20, in)
	eq(t, "Served", out.Served, 0)
	eq(t, "UnservedStock", out.UnservedStock, 10)
	eq(t, "RevenueCg", out.RevenueCg, 0)
	eq(t, "RepDelta", out.RepDelta, -8)
	eq(t, "RepAfter", out.RepAfter, 352)
}

func TestSettleRangeTwoHours(t *testing.T) {
	out := townmath.SettleRange(20, 2, baseIn())
	eq(t, "Served", out.Served, 20)
	eq(t, "UnservedStock", out.UnservedStock, 0)
	eq(t, "RevenueCg", out.RevenueCg, 12000)
	eq(t, "RepDelta", out.RepDelta, 4)
	eq(t, "StockLeft", out.StockLeft, 80)
	eq(t, "RepAfter", out.RepAfter, 364)
	eq(t, "HoursApplied", out.HoursApplied, 2)
}

func TestSettleRangeCap(t *testing.T) {
	out := townmath.SettleRange(0, 100, baseIn())
	eq(t, "HoursApplied", out.HoursApplied, 24)
}

func TestSettleRangeZeroHours(t *testing.T) {
	in := baseIn()
	out := townmath.SettleRange(20, 0, in)
	eq(t, "Served", out.Served, 0)
	eq(t, "UnservedStock", out.UnservedStock, 0)
	eq(t, "RevenueCg", out.RevenueCg, 0)
	eq(t, "RepDelta", out.RepDelta, 0)
	eq(t, "StockLeft", out.StockLeft, in.Stock)
	eq(t, "HoursApplied", out.HoursApplied, 0)
	// Chosen: rep is left unchanged, not zeroed.
	eq(t, "RepAfter", out.RepAfter, in.Rep)
}

func TestSettleRangeNegativeHours(t *testing.T) {
	in := baseIn()
	out := townmath.SettleRange(20, -5, in)
	eq(t, "HoursApplied", out.HoursApplied, 0)
	eq(t, "StockLeft", out.StockLeft, in.Stock)
	eq(t, "RepAfter", out.RepAfter, in.Rep)
}

func TestSettleRangeWrapsHour(t *testing.T) {
	// start 23 then hour 0: curve 4 then 2.
	in := baseIn()
	out := townmath.SettleRange(23, 2, in)
	one := townmath.SettleHour(23, in)
	two := townmath.SettleHour(0, townmath.SettleIn{
		PriceCg: in.PriceCg, MarketCg: in.MarketCg, Rep: one.RepAfter,
		Stock: one.StockLeft, Seats: in.Seats, EventBps: in.EventBps, StaffBps: in.StaffBps,
	})
	eq(t, "Served", out.Served, one.Served+two.Served)
	eq(t, "RepAfter", out.RepAfter, two.RepAfter)
	eq(t, "StockLeft", out.StockLeft, two.StockLeft)
}

func TestRepClamp(t *testing.T) {
	in := baseIn()
	in.Rep = 50
	in.Stock = 0
	out := townmath.SettleHour(20, in)
	eq(t, "RepAfter floor", out.RepAfter, 50)

	in = baseIn()
	in.Rep = 499
	out = townmath.SettleHour(20, in)
	eq(t, "RepAfter ceiling", out.RepAfter, 500)
}

func TestSettleHourZeroSeats(t *testing.T) {
	in := baseIn()
	in.Seats = 0
	out := townmath.SettleHour(20, in)
	eq(t, "Served", out.Served, 0)
	eq(t, "UnservedStock", out.UnservedStock, 0)
	eq(t, "RevenueCg", out.RevenueCg, 0)
	eq(t, "RepDelta", out.RepDelta, 0)
	eq(t, "StockLeft", out.StockLeft, 100)
}

func TestSettleHourNegativeInputs(t *testing.T) {
	in := baseIn()
	in.Seats = -3
	in.Stock = -10
	in.RegularBonus = -500
	out := townmath.SettleHour(20, in)
	eq(t, "Served", out.Served, 0)
	eq(t, "UnservedStock", out.UnservedStock, 0)
	eq(t, "RevenueCg", out.RevenueCg, 0)
	eq(t, "StockLeft", out.StockLeft, 0)

	// Negative bonus alone cannot make potential negative.
	in = baseIn()
	in.RegularBonus = -500
	out = townmath.SettleHour(20, in)
	eq(t, "Served neg bonus", out.Served, 0)
	eq(t, "UnservedStock neg bonus", out.UnservedStock, 0)
	eq(t, "RepDelta neg bonus", out.RepDelta, 0)
}

func TestSettleHourRegularBonus(t *testing.T) {
	// Dead hour 3 (curve 0): only regulars come.
	in := baseIn()
	in.RegularBonus = 3
	out := townmath.SettleHour(3, in)
	eq(t, "Served", out.Served, 3)
	eq(t, "RevenueCg", out.RevenueCg, 1800)
}

func TestSettleHourEventAndStaff(t *testing.T) {
	// 16 * 1.0 * 1.176 = 18; event 15000 -> 27; staff 12000 -> 32; seats 20 -> cap 40.
	in := baseIn()
	in.Seats = 20
	in.EventBps = 15000
	in.StaffBps = 12000
	out := townmath.SettleHour(20, in)
	eq(t, "Served", out.Served, 32)
}
