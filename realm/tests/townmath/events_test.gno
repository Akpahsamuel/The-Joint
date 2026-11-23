package townmath_test

import (
	"testing"

	"gno.land/p/tavern/townmath"
)

func TestMixVector(t *testing.T) {
	if got := townmath.Mix(0); got != 0xE220A8397B1DCDAF {
		t.Fatalf("Mix(0) = %x, want e220a8397b1dcdaf", got)
	}
}

func TestEventDeterministic(t *testing.T) {
	for d := int64(0); d < 50; d++ {
		if townmath.EventForDay(7, d) != townmath.EventForDay(7, d) {
			t.Fatalf("day %d not deterministic", d)
		}
	}
}

func TestEventShape(t *testing.T) {
	none := townmath.Event{Kind: townmath.EventNone, BoostBps: 10000, GrainMulBps: 10000}
	seen := [5]bool{}
	for d := int64(0); d < 2000; d++ {
		e := townmath.EventForDay(42, d)
		seen[e.Kind] = true
		var want townmath.Event
		switch e.Kind {
		case townmath.EventNone:
			want = none
		case townmath.EventFestival:
			want = townmath.Event{townmath.EventFestival, 17000, 10000, 0, 24}
		case townmath.EventShortage:
			want = townmath.Event{townmath.EventShortage, 10000, 18000, 0, 24}
		case townmath.EventRival:
			want = townmath.Event{townmath.EventRival, 7000, 10000, 0, 24}
		case townmath.EventTaxDay:
			want = townmath.Event{townmath.EventTaxDay, 10000, 10000, 800, 24}
		default:
			t.Fatalf("unknown kind %d", e.Kind)
		}
		if e != want {
			t.Fatalf("day %d: got %v want %v", d, e, want)
		}
	}
	for k := 0; k < 5; k++ {
		if !seen[k] {
			t.Fatalf("kind %d never seen", k)
		}
	}
}

func TestEventDistribution(t *testing.T) {
	var c [5]int
	for d := int64(0); d < 10000; d++ {
		c[townmath.EventForDay(42, d).Kind]++
	}
	t.Logf("counts none=%d festival=%d shortage=%d rival=%d tax=%d", c[0], c[1], c[2], c[3], c[4])
	in := func(name string, v, lo, hi int) {
		if v < lo || v > hi {
			t.Fatalf("%s = %d, want %d..%d", name, v, lo, hi)
		}
	}
	in("none", c[townmath.EventNone], 5000, 6000)
	in("festival", c[townmath.EventFestival], 1200, 1800)
	in("shortage", c[townmath.EventShortage], 1200, 1800)
	in("rival", c[townmath.EventRival], 500, 1100)
	in("tax", c[townmath.EventTaxDay], 400, 1000)
}

func TestEventNegativeDay(t *testing.T) {
	// must not panic; result is still one of the known kinds.
	e := townmath.EventForDay(1, -5)
	if e.Kind < townmath.EventNone || e.Kind > townmath.EventTaxDay {
		t.Fatalf("bad kind %d", e.Kind)
	}
}
