package pow

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/binary"
	"errors"
	"sync"
	"time"
)

// Challenge is a single-use hashcash-style PoW token.
type Challenge struct {
	ID         string
	Difficulty int
	ExpiresAt  time.Time
}

// Store issues and consumes PoW challenges.
type Store struct {
	mu         sync.Mutex
	items      map[string]Challenge
	difficulty int
	ttl        time.Duration
	now        func() time.Time
}

func NewStore(difficulty int, ttl time.Duration) *Store {
	return &Store{
		items:      make(map[string]Challenge),
		difficulty: difficulty,
		ttl:        ttl,
		now:        time.Now,
	}
}

// Issue creates a new challenge.
func (s *Store) Issue() Challenge {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.gcLocked()
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	id := hex.EncodeToString(b)
	c := Challenge{
		ID:         id,
		Difficulty: s.difficulty,
		ExpiresAt:  s.now().Add(s.ttl),
	}
	s.items[id] = c
	return c
}

// Verify checks the nonce and consumes the challenge (single use).
func (s *Store) Verify(challengeID, nonce string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.gcLocked()
	c, ok := s.items[challengeID]
	if !ok {
		return errors.New("unknown or used challenge")
	}
	if s.now().After(c.ExpiresAt) {
		delete(s.items, challengeID)
		return errors.New("challenge expired")
	}
	if !Valid(challengeID, nonce, c.Difficulty) {
		return errors.New("bad proof of work")
	}
	delete(s.items, challengeID)
	return nil
}

// Valid reports whether SHA-256(challenge:nonce) has difficulty leading zero bits.
func Valid(challenge, nonce string, difficulty int) bool {
	sum := sha256.Sum256([]byte(challenge + ":" + nonce))
	return leadingZeroBits(sum[:]) >= difficulty
}

func leadingZeroBits(b []byte) int {
	n := 0
	for _, x := range b {
		for i := 7; i >= 0; i-- {
			if (x>>uint(i))&1 == 0 {
				n++
			} else {
				return n
			}
		}
	}
	return n
}

func (s *Store) gcLocked() {
	now := s.now()
	for id, c := range s.items {
		if now.After(c.ExpiresAt) {
			delete(s.items, id)
		}
	}
}

// Solve finds a nonce for tests (bounded search).
func Solve(challenge string, difficulty int) (string, bool) {
	var buf [8]byte
	for i := uint64(0); i < 1<<28; i++ {
		binary.BigEndian.PutUint64(buf[:], i)
		nonce := hex.EncodeToString(buf[:])
		if Valid(challenge, nonce, difficulty) {
			return nonce, true
		}
	}
	return "", false
}
