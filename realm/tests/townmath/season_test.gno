package townmath_test

import (
	"testing"

	"gno.land/p/tavern/townmath"
)

func TestPayoutSchedule(t *testing.T) {
	var sum int64
	for _, b := range townmath.PayoutBps {
		sum += b
	}
	eq(t, "sum bps", sum, 10000)
	eq(t, "rank1", townmath.Payout(1_000_000, 1), 300000)
	eq(t, "rank0", townmath.Payout(1_000_000, 0), 0)
	eq(t, "rank11", townmath.Payout(1_000_000, 11), 0)
	eq(t, "rank-1", townmath.Payout(1_000_000, -1), 0)
	eq(t, "negative pot", townmath.Payout(-1_000_000, 1), 0)
	eq(t, "zero pot", townmath.Payout(0, 1), 0)
	var total int64
	for r := 1; r <= 10; r++ {
		total += townmath.Payout(10_000, r)
	}
	eq(t, "sum ranks", total, 10_000)
	// never pays out more than the pot, even with rounding.
	total = 0
	for r := 1; r <= 10; r++ {
		total += townmath.Payout(999_999, r)
	}
	if total > 999_999 {
		t.Fatalf("paid %d > pot", total)
	}
}

func TestSeasonScore(t *testing.T) {
	eq(t, "score", townmath.SeasonScore(250000, 360), 3220)
	eq(t, "zero", townmath.SeasonScore(0, 0), 0)
}

func TestCapGain(t *testing.T) {
	eq(t, "capped", townmath.CapGain(100, 500, 50), 150)
	eq(t, "under", townmath.CapGain(100, 120, 50), 120)
	eq(t, "drop", townmath.CapGain(100, 80, 50), 80)
	eq(t, "negative cap", townmath.CapGain(100, 500, -10), 100)
}

func TestSplitPayment(t *testing.T) {
	p, tr := townmath.SplitPayment(2_000_000, 7000)
	eq(t, "pot", p, 1_400_000)
	eq(t, "treasury", tr, 600_000)
	p, tr = townmath.SplitPayment(3, 7000)
	eq(t, "pot3", p, 2)
	eq(t, "treasury3", tr, 1)
	big := int64(9_000_000_000_000_000)
	p, tr = townmath.SplitPayment(big, 7000)
	eq(t, "big sum", p+tr, big)
	if p < 0 || tr < 0 {
		t.Fatalf("negative split %d %d", p, tr)
	}
	p, tr = townmath.SplitPayment(-5, 7000)
	eq(t, "neg pot", p, 0)
	eq(t, "neg treasury", tr, 0)
	p, tr = townmath.SplitPayment(100, 20000)
	eq(t, "bps>100% pot", p, 100)
	eq(t, "bps>100% treasury", tr, 0)
	p, tr = townmath.SplitPayment(100, -1)
	eq(t, "bps<0 pot", p, 0)
	eq(t, "bps<0 treasury", tr, 100)
}

func owners(top []townmath.Entry) string {
	s := ""
	for _, e := range top {
		s += e.Owner + ","
	}
	return s
}

func TestUpdateTop(t *testing.T) {
	// insert into empty
	top := townmath.UpdateTop(nil, townmath.Entry{"a", 10}, 3)
	if owners(top) != "a," {
		t.Fatalf("empty insert: %s", owners(top))
	}
	top = townmath.UpdateTop(top, townmath.Entry{"b", 30}, 3)
	top = townmath.UpdateTop(top, townmath.Entry{"c", 20}, 3)
	if owners(top) != "b,c,a," {
		t.Fatalf("sorted: %s", owners(top))
	}
	// lower than full list is dropped
	low := townmath.UpdateTop(top, townmath.Entry{"d", 5}, 3)
	if owners(low) != "b,c,a," {
		t.Fatalf("drop low: %s", owners(low))
	}
	// higher pushes the last one out
	hi := townmath.UpdateTop(top, townmath.Entry{"d", 25}, 3)
	if owners(hi) != "b,d,c," {
		t.Fatalf("push out: %s", owners(hi))
	}
	// replace same owner with higher score moves it up
	up := townmath.UpdateTop(top, townmath.Entry{"a", 40}, 3)
	if owners(up) != "a,b,c," || len(up) != 3 || up[0].Score != 40 {
		t.Fatalf("replace up: %v", up)
	}
	// replace with lower score uses the new score (brief: replace)
	down := townmath.UpdateTop(top, townmath.Entry{"b", 1}, 3)
	if owners(down) != "c,a,b," || down[2].Score != 1 {
		t.Fatalf("replace down: %v", down)
	}
	// tie keeps earlier first
	tie := townmath.UpdateTop(top, townmath.Entry{"e", 20}, 4)
	if owners(tie) != "b,c,e,a," {
		t.Fatalf("tie: %s", owners(tie))
	}
	// input unchanged after all the calls above
	if len(top) != 3 || top[0] != (townmath.Entry{"b", 30}) || top[1] != (townmath.Entry{"c", 20}) || top[2] != (townmath.Entry{"a", 10}) {
		t.Fatalf("input mutated: %v", top)
	}
}

func TestUpdateTopPureBackingArray(t *testing.T) {
	// spare capacity must not be written to.
	backing := make([]townmath.Entry, 2, 5)
	backing[0] = townmath.Entry{"x", 9}
	backing[1] = townmath.Entry{"y", 5}
	_ = townmath.UpdateTop(backing, townmath.Entry{"z", 7}, 5)
	full := backing[:5]
	if full[2] != (townmath.Entry{}) {
		t.Fatalf("spare capacity written: %v", full[2])
	}
	if backing[0] != (townmath.Entry{"x", 9}) || backing[1] != (townmath.Entry{"y", 5}) {
		t.Fatalf("input mutated: %v", backing)
	}
}

func TestUpdateTopEdges(t *testing.T) {
	top := []townmath.Entry{{"a", 3}}
	if got := townmath.UpdateTop(top, townmath.Entry{"b", 5}, 0); got == nil || len(got) != 0 {
		t.Fatalf("n=0: %v", got)
	}
	if got := townmath.UpdateTop(top, townmath.Entry{"b", 5}, -2); got == nil || len(got) != 0 {
		t.Fatalf("n<0: %v", got)
	}
	// empty owner is ignored, list returned as a copy
	got := townmath.UpdateTop(top, townmath.Entry{"", 99}, 3)
	if owners(got) != "a," {
		t.Fatalf("empty owner: %v", got)
	}
	// existing list longer than n is truncated
	long := []townmath.Entry{{"a", 3}, {"b", 2}, {"c", 1}}
	if got := townmath.UpdateTop(long, townmath.Entry{"d", 0}, 2); owners(got) != "a,b," {
		t.Fatalf("truncate: %v", got)
	}
	if len(long) != 3 {
		t.Fatalf("input mutated")
	}
}

// InsertTop must give exactly UpdateTop's board on pseudo-random sequences
// (repeat owners, ties, lower and higher scores, empty owners), for several
// board sizes, while writing only inside its fixed buffer.
func TestInsertTopMatchesUpdateTop(t *testing.T) {
	names := []string{"a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", ""}
	for _, n := range []int{1, 2, 3, 10} {
		var model []townmath.Entry
		buf := make([]townmath.Entry, n)
		length := 0
		x := uint64(n) * 7919
		for step := 0; step < 600; step++ {
			x = townmath.Mix(x)
			e := townmath.Entry{Owner: names[x%uint64(len(names))], Score: int64((x >> 8) % 12)}
			model = townmath.UpdateTop(model, e, n)
			length = townmath.InsertTop(buf, length, e)
			if length != len(model) {
				t.Fatalf("n=%d step %d: length %d, UpdateTop %d", n, step, length, len(model))
			}
			for i := 0; i < length; i++ {
				if buf[i] != model[i] {
					t.Fatalf("n=%d step %d: entry %d = %v, UpdateTop %v", n, step, i, buf[i], model[i])
				}
			}
			for i := length; i < n; i++ {
				if buf[i] != (townmath.Entry{}) {
					t.Fatalf("n=%d step %d: stale entry %d = %v", n, step, i, buf[i])
				}
			}
		}
	}
}

func TestInsertTopEdges(t *testing.T) {
	if got := townmath.InsertTop(nil, 3, townmath.Entry{"a", 1}); got != 0 {
		t.Fatalf("empty buffer: %d", got)
	}
	buf := make([]townmath.Entry, 2)
	if got := townmath.InsertTop(buf, -4, townmath.Entry{"a", 1}); got != 1 || buf[0] != (townmath.Entry{"a", 1}) {
		t.Fatalf("negative length: %d %v", got, buf)
	}
	if got := townmath.InsertTop(buf, 9, townmath.Entry{"", 99}); got != 2 {
		t.Fatalf("length clamp / empty owner: %d", got)
	}
}
