package townmath_test

import (
	"testing"

	"gno.land/p/tavern/townmath"
)

func eq(t *testing.T, name string, got, want int64) {
	t.Helper()
	if got != want {
		t.Fatalf("%s: got %d, want %d", name, got, want)
	}
}

func TestPriceFactorBps(t *testing.T) {
	eq(t, "(600,600)", townmath.PriceFactorBps(600, 600), 10000)
	eq(t, "(700,600)", townmath.PriceFactorBps(700, 600), 6334)
	eq(t, "(300,600) clamp", townmath.PriceFactorBps(300, 600), 20000)
	eq(t, "(2000,600) clamp", townmath.PriceFactorBps(2000, 600), 800)
	eq(t, "(600,0)", townmath.PriceFactorBps(600, 0), 10000)
}

func TestRepFactorBps(t *testing.T) {
	eq(t, "0", townmath.RepFactorBps(0), 6000)
	eq(t, "500", townmath.RepFactorBps(500), 14000)
	eq(t, "-5", townmath.RepFactorBps(-5), 6000)
	eq(t, "900", townmath.RepFactorBps(900), 14000)
}

func TestHourCurve(t *testing.T) {
	eq(t, "20", townmath.HourCurve(20), 16)
	eq(t, "3", townmath.HourCurve(3), 0)
	eq(t, "24 wraps", townmath.HourCurve(24), 2)
	eq(t, "-1 wraps", townmath.HourCurve(-1), 4)
}

func TestSupplyBps(t *testing.T) {
	eq(t, "(500,1000)", townmath.SupplyBps(500, 1000), 5000)
	eq(t, "target 0", townmath.SupplyBps(500, 0), 5000)
}

func TestPriceFromSupply(t *testing.T) {
	eq(t, "(600,5000)", townmath.PriceFromSupply(600, 5000), 600)
	eq(t, "(600,1500)", townmath.PriceFromSupply(600, 1500), 789)
	eq(t, "(600,8800)", townmath.PriceFromSupply(600, 8800), 394)
	eq(t, "(600,100) clamp", townmath.PriceFromSupply(600, 100), 789)
	eq(t, "(600,20000) clamp", townmath.PriceFromSupply(600, 20000), 394)
	eq(t, "min 1", townmath.PriceFromSupply(0, 5000), 1)
	if townmath.PriceFromSupply(1, 8800) < 1 {
		t.Fatal("price below 1")
	}
}

func TestDriftSupply(t *testing.T) {
	eq(t, "(1000,1000,1)", townmath.DriftSupply(1000, 1000, 1), 990)
	eq(t, "(1000,1000,2)", townmath.DriftSupply(1000, 1000, 2), 981)
	eq(t, "(0,1000,1)", townmath.DriftSupply(0, 1000, 1), 10)
	eq(t, "cap 48", townmath.DriftSupply(1000, 1000, 1000), townmath.DriftSupply(1000, 1000, 48))
	eq(t, "48 vs 49", townmath.DriftSupply(0, 1000, 49), townmath.DriftSupply(0, 1000, 48))
	eq(t, "0 hours", townmath.DriftSupply(123, 1000, 0), 123)
}

func TestMulBps(t *testing.T) {
	eq(t, "big", townmath.MulBps(9_000_000_000_000_000, 7000), 6_300_000_000_000_000)
	eq(t, "(3,7000)", townmath.MulBps(3, 7000), 2)
}
