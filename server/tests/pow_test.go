package tests

import (
	"testing"
	"time"

	"taverntown/server/internal/pow"
)

func TestPOWSolveAndConsume(t *testing.T) {
	s := pow.NewStore(10, time.Minute)
	c := s.Issue()
	nonce, ok := pow.Solve(c.ID, c.Difficulty)
	if !ok {
		t.Fatal("solve")
	}
	if err := s.Verify(c.ID, nonce); err != nil {
		t.Fatal(err)
	}
	if err := s.Verify(c.ID, nonce); err == nil {
		t.Fatal("expected replay failure")
	}
}

func TestPOWExpire(t *testing.T) {
	s := pow.NewStore(8, time.Millisecond)
	c := s.Issue()
	nonce, ok := pow.Solve(c.ID, c.Difficulty)
	if !ok {
		t.Fatal("solve")
	}
	time.Sleep(5 * time.Millisecond)
	if err := s.Verify(c.ID, nonce); err == nil {
		t.Fatal("expected expired")
	}
}
