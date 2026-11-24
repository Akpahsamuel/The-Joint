package townmath_test

import (
	"testing"

	"gno.land/p/tavern/townmath"
)

func TestPoolPowMilliExact(t *testing.T) {
	eq(t, "(1,2)", townmath.PoolPowMilli(1, 2), 1000)
	eq(t, "(16,2)", townmath.PoolPowMilli(16, 2), 8000)
	eq(t, "(81,2)", townmath.PoolPowMilli(81, 2), 27000)
	eq(t, "(256,2)", townmath.PoolPowMilli(256, 2), 64000)
	eq(t, "(16,1)", townmath.PoolPowMilli(16, 1), 4000)
	eq(t, "(256,3)", townmath.PoolPowMilli(256, 3), 128000)
	eq(t, "(0,2)", townmath.PoolPowMilli(0, 2), 0)
	eq(t, "(-5,2)", townmath.PoolPowMilli(-5, 2), 0)
}

func TestPoolPowMilliApprox(t *testing.T) {
	v := townmath.PoolPowMilli(10, 2)
	if v < 5600 || v > 5640 {
		t.Fatalf("(10,2): got %d, want 5600..5640", v)
	}
	v = townmath.PoolPowMilli(1000, 2)
	if v < 177000 || v > 178500 {
		t.Fatalf("(1000,2): got %d, want 177000..178500", v)
	}
	for k := 1; k <= 3; k++ {
		prev := int64(0)
		for n := int64(1); n <= 2000; n += 7 {
			cur := townmath.PoolPowMilli(n, k)
			if cur < prev {
				t.Fatalf("k=%d n=%d: %d < previous %d", k, n, cur, prev)
			}
			prev = cur
		}
	}
}

func TestPoolPowMilliClamp(t *testing.T) {
	eq(t, "k=0 as 1", townmath.PoolPowMilli(16, 0), townmath.PoolPowMilli(16, 1))
	eq(t, "k=-3 as 1", townmath.PoolPowMilli(16, -3), townmath.PoolPowMilli(16, 1))
	eq(t, "k=9 as 3", townmath.PoolPowMilli(256, 9), townmath.PoolPowMilli(256, 3))
	big := townmath.PoolPowMilli(1<<60, 2)
	eq(t, "huge n", big, townmath.PoolPowMilli(1000000, 2))
	if big <= 0 {
		t.Fatalf("huge n gave non-positive %d", big)
	}
	eq(t, "huge n k=3", townmath.PoolPowMilli(1<<62, 3), townmath.PoolPowMilli(1000000, 3))
}

func TestPoolConstants(t *testing.T) {
	eq(t, "PoolExponentK", int64(townmath.PoolExponentK), 2)
	eq(t, "PoolScaleBps", int64(townmath.PoolScaleBps), 10000)
}

func TestPoolCustomersMilli(t *testing.T) {
	eq(t, "(20,16)", townmath.PoolCustomersMilli(20, 16, 2, 10000), 128000)
	eq(t, "(12,81,x2)", townmath.PoolCustomersMilli(12, 81, 2, 20000), 324000)
	eq(t, "dead hour", townmath.PoolCustomersMilli(3, 16, 2, 10000), 0)
	eq(t, "no pubs", townmath.PoolCustomersMilli(20, 0, 2, 10000), 0)
	eq(t, "negative scale", townmath.PoolCustomersMilli(20, 16, 2, -5), 0)
	eq(t, "huge scale clamps", townmath.PoolCustomersMilli(20, 16, 2, 1<<60), townmath.PoolCustomersMilli(20, 16, 2, 100000))
}

func TestPubWeight(t *testing.T) {
	base := townmath.WeightIn{PriceCg: 600, MarketCg: 600, Rep: 360, Seats: 5, StaffBps: 10000, AdBps: 10000}
	eq(t, "base", townmath.PubWeight(base), 58800)

	w := base
	w.AdBps = 12500
	eq(t, "ad 12500", townmath.PubWeight(w), 73500)

	w = base
	w.StaffBps = 12500
	eq(t, "staff 12500", townmath.PubWeight(w), 73500)

	w = base
	w.PriceCg = 700
	eq(t, "price 700", townmath.PubWeight(w), 37240)

	w = base
	w.Seats = 0
	eq(t, "seats 0", townmath.PubWeight(w), 0)

	w = base
	w.Seats = 99
	eq(t, "seats 99", townmath.PubWeight(w), 588000)

	w = base
	w.Seats = -4
	eq(t, "seats -4", townmath.PubWeight(w), 0)

	w = base
	w.MarketCg = 0
	// Market 0 makes the price factor neutral (10000): 10000*11760/10000*5.
	eq(t, "market 0", townmath.PubWeight(w), 58800)
	w = base
	w.PriceCg = 0
	w.MarketCg = 600
	// Free menu price hits the 20000 price cap: 20000*11760/10000*5.
	eq(t, "price 0", townmath.PubWeight(w), 117600)
	w = townmath.WeightIn{}
	eq(t, "zero value", townmath.PubWeight(w), 0)
}

func TestPubShareMilli(t *testing.T) {
	eq(t, "half", townmath.PubShareMilli(128000, 58800, 117600), 64000)
	eq(t, "third", townmath.PubShareMilli(100000, 1, 3), 33333)
	eq(t, "no total", townmath.PubShareMilli(100000, 5, 0), 0)
	eq(t, "no pool", townmath.PubShareMilli(0, 5, 10), 0)
	eq(t, "no weight", townmath.PubShareMilli(100000, 0, 10), 0)
	eq(t, "weight over total", townmath.PubShareMilli(100000, 300, 200), 100000)
	eq(t, "huge pool clamps", townmath.PubShareMilli(1<<62, 1, 1), 10000000)
	eq(t, "huge weights no overflow", townmath.PubShareMilli(10000000, 1<<62, 1<<62+1), 10000000*100000000/(1<<62+1))

	pool := int64(100000)
	total := int64(0)
	for w := int64(1); w <= 10; w++ {
		total += w
	}
	sum := int64(0)
	for w := int64(1); w <= 10; w++ {
		sum += townmath.PubShareMilli(pool, w, total)
	}
	if sum > pool {
		t.Fatalf("shares sum %d exceeds pool %d", sum, pool)
	}
}

func TestCarryDemand(t *testing.T) {
	c, r := townmath.CarryDemand(1500, 0)
	eq(t, "1500,0 c", c, 1)
	eq(t, "1500,0 r", r, 500)
	c, r = townmath.CarryDemand(1500, 500)
	eq(t, "1500,500 c", c, 2)
	eq(t, "1500,500 r", r, 0)
	c, r = townmath.CarryDemand(999, 1)
	eq(t, "999,1 c", c, 1)
	eq(t, "999,1 r", r, 0)
	c, r = townmath.CarryDemand(-50, 300)
	eq(t, "-50,300 c", c, 0)
	eq(t, "-50,300 r", r, 300)
	c, r = townmath.CarryDemand(0, -7)
	eq(t, "0,-7 c", c, 0)
	eq(t, "0,-7 r", r, 0)
	c, r = townmath.CarryDemand(0, 5000)
	eq(t, "0,5000 c", c, 0)
	eq(t, "0,5000 r", r, 999)

	totalCust := int64(0)
	carry := int64(0)
	for i := 0; i < 1000; i++ {
		c, carry = townmath.CarryDemand(333, carry)
		totalCust += c
	}
	eq(t, "1000 steps customers", totalCust, 333)
	eq(t, "1000 steps carry", carry, 0)
}
