package town

import (
	"chain/runtime/unsafe"
	"time"
)

// Admin returns the admin address (the deployer).
func Admin() address {
	return admin.Owner()
}

// SetSecondsPerGameHour sets the real seconds per game hour (10 to 3600).
// Admin only. Game hours stay continuous: the clock is re-anchored at the
// current hour (old speed) before the new speed applies. Same value: no-op.
func SetSecondsPerGameHour(cur realm, s int64) {
	assertAdmin(cur)
	assertNoSend()
	if s < MinSecondsPerGameHour || s > MaxSecondsPerGameHour {
		panic("town: seconds per game hour must be 10 to 3600")
	}
	if s == params.SecondsPerGameHour {
		return
	}
	hourBase = CurrentGameHour() // at the old speed
	anchorUnix = time.Now().Unix()
	params.SecondsPerGameHour = s
}

// SetPotBps sets the share of GNOT shop sales that goes to the season pot,
// in basis points (0 to 10000). Admin only.
func SetPotBps(cur realm, bps int64) {
	assertAdmin(cur)
	assertNoSend()
	if bps < MinPotBps || bps > MaxPotBps {
		panic("town: pot bps must be 0 to 10000")
	}
	params.PotBps = bps
}

// SetPaused pauses or resumes all game actions. Reads keep working. Admin only.
func SetPaused(cur realm, p bool) {
	assertAdmin(cur)
	assertNoSend()
	params.Paused = p
}

func assertAdmin(cur realm) {
	if !admin.OwnedBy(cur.Previous().Address()) {
		panic("town: admin only")
	}
}

// assertNotPaused guards every game action.
func assertNotPaused() {
	if params.Paused {
		panic("town: game is paused")
	}
}

// assertNoSend rejects attached coins on functions that do not take payment;
// without it coins sent by mistake would be stuck in the realm.
func assertNoSend() {
	if len(unsafe.OriginSend()) != 0 {
		panic("town: this function takes no coins")
	}
}
