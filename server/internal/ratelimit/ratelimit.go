package ratelimit

import (
	"sync"
	"time"
)

// Limiter is a simple in-memory token bucket / sliding window for login IPs.
type Limiter struct {
	mu      sync.Mutex
	window  time.Duration
	limit   int
	hits    map[string][]time.Time
	now     func() time.Time
}

func New(limit int, window time.Duration) *Limiter {
	return &Limiter{
		window: window,
		limit:  limit,
		hits:   make(map[string][]time.Time),
		now:    time.Now,
	}
}

// Allow records a hit and returns false when over limit.
func (l *Limiter) Allow(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	cut := now.Add(-l.window)
	xs := l.hits[key]
	j := 0
	for _, t := range xs {
		if t.After(cut) {
			xs[j] = t
			j++
		}
	}
	xs = xs[:j]
	if len(xs) >= l.limit {
		l.hits[key] = xs
		return false
	}
	l.hits[key] = append(xs, now)
	return true
}
