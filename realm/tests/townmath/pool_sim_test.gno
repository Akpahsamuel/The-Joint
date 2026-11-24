package townmath_test

import (
	"testing"

	"gno.land/p/tavern/townmath"
)

// Pool economy simulation (Task 9). N identical pubs share one customer pool.
// The test prints a table and asserts invariants only. It is the input for the
// GO/NO-GO decision on the pool formula, not a regression test of values.

const (
	simDays       = 5
	simStock      = int64(1000000000)
	simPoolCapMax = int64(10000000) // townmath caps poolMilli at this in PubShareMilli
)

// simResult holds the figures of the last simulated day for one pub.
type simResult struct {
	pubCg       int64 // revenue per pub per day, in centigold
	townCg      int64 // N * pubCg
	capHours    int64 // hours where customers >= seats*2
	lostCust    int64 // customers - served, summed over the day
	customers   int64 // customers per pub per day
	poolCapHits int64 // hours where the pool exceeded the share-math cap
}

func simGold(cg int64) string {
	whole := cg / 100
	frac := cg % 100
	s := itoa64(whole) + "."
	if frac < 10 {
		s += "0"
	}
	return s + itoa64(frac)
}

func itoa64(v int64) string {
	if v == 0 {
		return "0"
	}
	neg := v < 0
	if neg {
		v = -v
	}
	digits := ""
	for v > 0 {
		digits = string(rune('0'+v%10)) + digits
		v /= 10
	}
	if neg {
		return "-" + digits
	}
	return digits
}

func simNonNeg(t *testing.T, label string, v int64) {
	t.Helper()
	if v < 0 {
		t.Fatalf("negative value %s = %d", label, v)
	}
}

// simulate runs simDays days of 24 hours for n identical pubs and returns the
// figures of the last day. With useCarry false, demand is floored every hour.
func simulate(t *testing.T, n int64, k int, scale int64, useCarry bool) simResult {
	t.Helper()
	w := townmath.PubWeight(townmath.WeightIn{
		PriceCg: 600, MarketCg: 600, Rep: 360, Seats: 5, StaffBps: 10000, AdBps: 10000,
	})
	total := n * w
	in := townmath.SettleIn{
		PriceCg: 600, MarketCg: 600, Rep: 360, Stock: simStock, Seats: 5,
		EventBps: 10000, StaffBps: 10000,
	}
	var carry int64
	var res simResult
	for day := 0; day < simDays; day++ {
		res = simResult{}
		for h := 0; h < 24; h++ {
			poolMilli := townmath.PoolCustomersMilli(h, n, k, scale)
			share := townmath.PubShareMilli(poolMilli, w, total)
			if n*share > poolMilli {
				t.Fatalf("shares exceed pool: N=%d k=%d scale=%d day=%d hour=%d N*share=%d pool=%d",
					n, k, scale, day, h, n*share, poolMilli)
			}
			if poolMilli > simPoolCapMax {
				res.poolCapHits++
			}
			var cust int64
			if useCarry {
				cust, carry = townmath.CarryDemand(share, carry)
			} else {
				cust = share / 1000
			}
			in.Stock = simStock
			in.Rep = 360
			out := townmath.SettleHourDemand(in, cust)
			simNonNeg(t, "customers", cust)
			simNonNeg(t, "served", out.Served)
			simNonNeg(t, "revenue", out.RevenueCg)
			simNonNeg(t, "carry", carry)
			res.pubCg += out.RevenueCg
			res.customers += cust
			if cust >= in.Seats*2 {
				res.capHours++
			}
			res.lostCust += cust - out.Served
		}
	}
	res.townCg = n * res.pubCg
	simNonNeg(t, "pubCg", res.pubCg)
	simNonNeg(t, "townCg", res.townCg)
	simNonNeg(t, "capHours", res.capHours)
	simNonNeg(t, "lostCust", res.lostCust)
	return res
}

func TestPoolEconomySim(t *testing.T) {
	ns := []int64{1, 10, 100, 1000}
	ks := []int{1, 2, 3}
	scales := []int64{10000, 20000}

	println("SIM table: pubGold per pub per day, townGold = N * pubGold, last of 5 days, carry on")
	for _, k := range ks {
		for _, scale := range scales {
			var prev simResult
			for i, n := range ns {
				r := simulate(t, n, k, scale, true)
				println("SIM N=" + itoa64(n) + " k=" + itoa64(int64(k)) + " scale=" + itoa64(scale) +
					" pubGold=" + simGold(r.pubCg) + " townGold=" + simGold(r.townCg) +
					" capHours=" + itoa64(r.capHours) + " lostCust=" + itoa64(r.lostCust) +
					" custPerPub=" + itoa64(r.customers) + " poolCapHours=" + itoa64(r.poolCapHits))
				if i > 0 {
					if r.pubCg > prev.pubCg {
						t.Fatalf("per-pub revenue rose with N: k=%d scale=%d N=%d pubCg=%d prev=%d",
							k, scale, n, r.pubCg, prev.pubCg)
					}
					if r.townCg < prev.townCg {
						t.Fatalf("town revenue fell with N: k=%d scale=%d N=%d townCg=%d prev=%d",
							k, scale, n, r.townCg, prev.townCg)
					}
				}
				prev = r
			}
		}
	}

	println("NOCARRY table: k=2 scale=10000, demand floored per hour (carry off)")
	var prev simResult
	for i, n := range ns {
		r := simulate(t, n, 2, 10000, false)
		c := simulate(t, n, 2, 10000, true)
		println("NOCARRY N=" + itoa64(n) + " k=2 scale=10000 pubGold=" + simGold(r.pubCg) +
			" townGold=" + simGold(r.townCg) + " capHours=" + itoa64(r.capHours) +
			" lostCust=" + itoa64(r.lostCust) + " custPerPub=" + itoa64(r.customers))
		println("CUSTOMERS N=" + itoa64(n) + " k=2 scale=10000 withCarry=" + itoa64(c.customers) +
			" noCarry=" + itoa64(r.customers) + " deleted=" + itoa64(c.customers-r.customers))
		if i > 0 {
			if r.pubCg > prev.pubCg {
				t.Fatalf("no-carry per-pub revenue rose with N: N=%d pubCg=%d prev=%d", n, r.pubCg, prev.pubCg)
			}
			if r.townCg < prev.townCg {
				t.Fatalf("no-carry town revenue fell with N: N=%d townCg=%d prev=%d", n, r.townCg, prev.townCg)
			}
		}
		prev = r
	}
}
