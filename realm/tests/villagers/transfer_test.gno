package villagers_test

import (
	"testing"

	villagers "gno.land/r/tavern/villagers"
)

// Transfers go through the GRC721 caller teller: the actor is the signer, and
// every teller error aborts so nothing changes.
func TestTransferOwnerOnly(cur realm, t *testing.T) {
	owner := user("vt-owner")
	bob := user("vt-bob")
	carol := user("vt-carol")
	spender := user("vt-spender")
	operator := user("vt-operator")
	testing.SetRealm(testing.NewUserRealm(villagers.Admin()))
	townReady(cur, t)
	testing.SetRealm(testing.NewCodeRealm(fakeTown))
	id := villagers.MintFor(cross(cur), owner, 5, 10)
	id2 := villagers.MintFor(cross(cur), owner, 6, 10)
	rec := villagers.GetVillager(id)

	// A non-owner cannot move the owner's villager.
	testing.SetRealm(testing.NewUserRealm(bob))
	abortsContains(t, "not token owner or approved", func() { villagers.TransferFrom(cross(cur), owner, bob, id) })
	abortsContains(t, "not token owner or approved", func() { villagers.Approve(cross(cur), bob, id) })
	// Another realm is not the owner either.
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/dev/thief"))
	abortsContains(t, "not token owner or approved", func() { villagers.TransferFrom(cross(cur), owner, bob, id) })
	// Not even the town realm.
	testing.SetRealm(testing.NewCodeRealm(fakeTown))
	abortsContains(t, "not token owner or approved", func() { villagers.TransferFrom(cross(cur), owner, bob, id) })
	if villagers.OwnerOf(id) != owner {
		t.Fatalf("failed transfers moved the villager to %s", villagers.OwnerOf(id))
	}

	// Owner errors abort and change nothing.
	testing.SetRealm(testing.NewUserRealm(owner))
	abortsContains(t, "transfer to self", func() { villagers.TransferFrom(cross(cur), owner, owner, id) })
	abortsContains(t, "invalid address", func() { villagers.TransferFrom(cross(cur), owner, address(""), id) })
	abortsContains(t, "approval to current owner", func() { villagers.Approve(cross(cur), owner, id) })
	abortsContains(t, "approval to current owner", func() { villagers.SetApprovalForAll(cross(cur), owner, true) })
	abortsContains(t, "not token owner or approved", func() { villagers.TransferFrom(cross(cur), owner, bob, "999999999") })
	if villagers.OwnerOf(id) != owner {
		t.Fatalf("owner errors moved the villager to %s", villagers.OwnerOf(id))
	}

	// The owner's transfer works and keeps the record.
	villagers.TransferFrom(cross(cur), owner, bob, id)
	if villagers.OwnerOf(id) != bob {
		t.Fatalf("OwnerOf = %s after transfer, want bob", villagers.OwnerOf(id))
	}
	if after := villagers.GetVillager(id); !sameVillager(rec, after) {
		t.Fatalf("transfer changed the record: %s -> %s", showVillager(rec), showVillager(after))
	}
	// The old owner can no longer move it; the new owner must name the right from.
	abortsContains(t, "not token owner or approved", func() { villagers.TransferFrom(cross(cur), bob, owner, id) })
	testing.SetRealm(testing.NewUserRealm(bob))
	abortsContains(t, "incorrect owner", func() { villagers.TransferFrom(cross(cur), owner, carol, id) })

	// An approved spender can move one villager once.
	testing.SetRealm(testing.NewUserRealm(owner))
	villagers.Approve(cross(cur), spender, id2)
	testing.SetRealm(testing.NewUserRealm(spender))
	villagers.TransferFrom(cross(cur), owner, carol, id2)
	if villagers.OwnerOf(id2) != carol {
		t.Fatalf("approved transfer: OwnerOf = %s, want carol", villagers.OwnerOf(id2))
	}
	abortsContains(t, "not token owner or approved", func() { villagers.TransferFrom(cross(cur), carol, spender, id2) })

	// An operator approved for all can move the owner's villagers.
	testing.SetRealm(testing.NewUserRealm(bob))
	villagers.SetApprovalForAll(cross(cur), operator, true)
	testing.SetRealm(testing.NewUserRealm(operator))
	villagers.TransferFrom(cross(cur), bob, carol, id)
	if villagers.OwnerOf(id) != carol {
		t.Fatalf("operator transfer: OwnerOf = %s, want carol", villagers.OwnerOf(id))
	}
	// Revoked: the operator can no longer act for bob.
	testing.SetRealm(testing.NewUserRealm(bob))
	villagers.SetApprovalForAll(cross(cur), operator, false)
	testing.SetRealm(testing.NewUserRealm(carol))
	villagers.TransferFrom(cross(cur), carol, bob, id)
	testing.SetRealm(testing.NewUserRealm(operator))
	abortsContains(t, "not token owner or approved", func() { villagers.TransferFrom(cross(cur), bob, carol, id) })
	if villagers.OwnerOf(id) != bob {
		t.Fatalf("revoked operator moved the villager to %s", villagers.OwnerOf(id))
	}
}
