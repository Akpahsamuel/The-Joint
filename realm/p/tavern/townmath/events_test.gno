package townmath

import "testing"

func TestMixVector(t *testing.T) {
	if got := Mix(0); got != 0xE220A8397B1DCDAF {
		t.Fatalf("Mix(0) = %x, want e220a8397b1dcdaf", got)
	}
}

func TestEventDeterministic(t *testing.T) {
	for d := int64(0); d < 50; d++ {
		if EventForDay(7, d) != EventForDay(7, d) {
			t.Fatalf("day %d not deterministic", d)
		}
	}
}

func TestEventShape(t *testing.T) {
	none := Event{Kind: EventNone, BoostBps: 10000, GrainMulBps: 10000}
	seen := [5]bool{}
	for d := int64(0); d < 2000; d++ {
		e := EventForDay(42, d)
		seen[e.Kind] = true
		var want Event
		switch e.Kind {
		case EventNone:
			want = none
		case EventFestival:
			want = Event{EventFestival, 17000, 10000, 0, 24}
		case EventShortage:
			want = Event{EventShortage, 10000, 18000, 0, 24}
		case EventRival:
			want = Event{EventRival, 7000, 10000, 0, 24}
		case EventTaxDay:
			want = Event{EventTaxDay, 10000, 10000, 800, 24}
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
		c[EventForDay(42, d).Kind]++
	}
	t.Logf("counts none=%d festival=%d shortage=%d rival=%d tax=%d", c[0], c[1], c[2], c[3], c[4])
	in := func(name string, v, lo, hi int) {
		if v < lo || v > hi {
			t.Fatalf("%s = %d, want %d..%d", name, v, lo, hi)
		}
	}
	in("none", c[EventNone], 5000, 6000)
	in("festival", c[EventFestival], 1200, 1800)
	in("shortage", c[EventShortage], 1200, 1800)
	in("rival", c[EventRival], 500, 1100)
	in("tax", c[EventTaxDay], 400, 1000)
}

func TestEventNegativeDay(t *testing.T) {
	// must not panic; result is still one of the known kinds.
	e := EventForDay(1, -5)
	if e.Kind < EventNone || e.Kind > EventTaxDay {
		t.Fatalf("bad kind %d", e.Kind)
	}
}
