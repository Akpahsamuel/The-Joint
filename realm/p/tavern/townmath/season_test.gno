package townmath

import "testing"

func TestPayoutSchedule(t *testing.T) {
	var sum int64
	for _, b := range PayoutBps {
		sum += b
	}
	eq(t, "sum bps", sum, 10000)
	eq(t, "rank1", Payout(1_000_000, 1), 300000)
	eq(t, "rank0", Payout(1_000_000, 0), 0)
	eq(t, "rank11", Payout(1_000_000, 11), 0)
	eq(t, "rank-1", Payout(1_000_000, -1), 0)
	eq(t, "negative pot", Payout(-1_000_000, 1), 0)
	eq(t, "zero pot", Payout(0, 1), 0)
	var total int64
	for r := 1; r <= 10; r++ {
		total += Payout(10_000, r)
	}
	eq(t, "sum ranks", total, 10_000)
	// never pays out more than the pot, even with rounding.
	total = 0
	for r := 1; r <= 10; r++ {
		total += Payout(999_999, r)
	}
	if total > 999_999 {
		t.Fatalf("paid %d > pot", total)
	}
}

func TestSeasonScore(t *testing.T) {
	eq(t, "score", SeasonScore(250000, 360), 3220)
	eq(t, "zero", SeasonScore(0, 0), 0)
}

func TestCapGain(t *testing.T) {
	eq(t, "capped", CapGain(100, 500, 50), 150)
	eq(t, "under", CapGain(100, 120, 50), 120)
	eq(t, "drop", CapGain(100, 80, 50), 80)
	eq(t, "negative cap", CapGain(100, 500, -10), 100)
}

func TestSplitPayment(t *testing.T) {
	p, tr := SplitPayment(2_000_000, 7000)
	eq(t, "pot", p, 1_400_000)
	eq(t, "treasury", tr, 600_000)
	p, tr = SplitPayment(3, 7000)
	eq(t, "pot3", p, 2)
	eq(t, "treasury3", tr, 1)
	big := int64(9_000_000_000_000_000)
	p, tr = SplitPayment(big, 7000)
	eq(t, "big sum", p+tr, big)
	if p < 0 || tr < 0 {
		t.Fatalf("negative split %d %d", p, tr)
	}
	p, tr = SplitPayment(-5, 7000)
	eq(t, "neg pot", p, 0)
	eq(t, "neg treasury", tr, 0)
	p, tr = SplitPayment(100, 20000)
	eq(t, "bps>100% pot", p, 100)
	eq(t, "bps>100% treasury", tr, 0)
	p, tr = SplitPayment(100, -1)
	eq(t, "bps<0 pot", p, 0)
	eq(t, "bps<0 treasury", tr, 100)
}

func owners(top []Entry) string {
	s := ""
	for _, e := range top {
		s += e.Owner + ","
	}
	return s
}

func TestUpdateTop(t *testing.T) {
	// insert into empty
	top := UpdateTop(nil, Entry{"a", 10}, 3)
	if owners(top) != "a," {
		t.Fatalf("empty insert: %s", owners(top))
	}
	top = UpdateTop(top, Entry{"b", 30}, 3)
	top = UpdateTop(top, Entry{"c", 20}, 3)
	if owners(top) != "b,c,a," {
		t.Fatalf("sorted: %s", owners(top))
	}
	// lower than full list is dropped
	low := UpdateTop(top, Entry{"d", 5}, 3)
	if owners(low) != "b,c,a," {
		t.Fatalf("drop low: %s", owners(low))
	}
	// higher pushes the last one out
	hi := UpdateTop(top, Entry{"d", 25}, 3)
	if owners(hi) != "b,d,c," {
		t.Fatalf("push out: %s", owners(hi))
	}
	// replace same owner with higher score moves it up
	up := UpdateTop(top, Entry{"a", 40}, 3)
	if owners(up) != "a,b,c," || len(up) != 3 || up[0].Score != 40 {
		t.Fatalf("replace up: %v", up)
	}
	// replace with lower score uses the new score (brief: replace)
	down := UpdateTop(top, Entry{"b", 1}, 3)
	if owners(down) != "c,a,b," || down[2].Score != 1 {
		t.Fatalf("replace down: %v", down)
	}
	// tie keeps earlier first
	tie := UpdateTop(top, Entry{"e", 20}, 4)
	if owners(tie) != "b,c,e,a," {
		t.Fatalf("tie: %s", owners(tie))
	}
	// input unchanged after all the calls above
	if len(top) != 3 || top[0] != (Entry{"b", 30}) || top[1] != (Entry{"c", 20}) || top[2] != (Entry{"a", 10}) {
		t.Fatalf("input mutated: %v", top)
	}
}

func TestUpdateTopPureBackingArray(t *testing.T) {
	// spare capacity must not be written to.
	backing := make([]Entry, 2, 5)
	backing[0] = Entry{"x", 9}
	backing[1] = Entry{"y", 5}
	_ = UpdateTop(backing, Entry{"z", 7}, 5)
	full := backing[:5]
	if full[2] != (Entry{}) {
		t.Fatalf("spare capacity written: %v", full[2])
	}
	if backing[0] != (Entry{"x", 9}) || backing[1] != (Entry{"y", 5}) {
		t.Fatalf("input mutated: %v", backing)
	}
}

func TestUpdateTopEdges(t *testing.T) {
	top := []Entry{{"a", 3}}
	if got := UpdateTop(top, Entry{"b", 5}, 0); got == nil || len(got) != 0 {
		t.Fatalf("n=0: %v", got)
	}
	if got := UpdateTop(top, Entry{"b", 5}, -2); got == nil || len(got) != 0 {
		t.Fatalf("n<0: %v", got)
	}
	// empty owner is ignored, list returned as a copy
	got := UpdateTop(top, Entry{"", 99}, 3)
	if owners(got) != "a," {
		t.Fatalf("empty owner: %v", got)
	}
	// existing list longer than n is truncated
	long := []Entry{{"a", 3}, {"b", 2}, {"c", 1}}
	if got := UpdateTop(long, Entry{"d", 0}, 2); owners(got) != "a,b," {
		t.Fatalf("truncate: %v", got)
	}
	if len(long) != 3 {
		t.Fatalf("input mutated")
	}
}
