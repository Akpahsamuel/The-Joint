package town

// CreateTavern opens a tavern for the calling user. One tavern per address.
// The name is 3 to 24 bytes of printable ASCII.
func CreateTavern(cur realm, name string) {
	prev := cur.Previous()
	// validate everything first; mutate only after
	if !prev.IsUserCall() {
		panic("town: CreateTavern must be a direct user call")
	}
	assertNotPaused()
	assertNoSend()
	validateName(name)
	owner := prev.Address()
	key := owner.String()
	if taverns.Has(key) {
		panic("town: address already has a tavern")
	}

	t := &Tavern{
		Owner:    owner,
		Name:     name,
		GoldCg:   params.StartGoldCg,
		Stock:    StartStock,
		PriceCg:  StartPriceCg,
		Rep:      StartRep,
		Seats:    StartSeats,
		LastHour: CurrentGameHour(),
	}
	taverns.Set(key, t)
}

// GetTavern returns a copy of owner's tavern, or nil if there is none.
// Changing the copy does not change realm state.
func GetTavern(owner string) *Tavern {
	v := taverns.Get(owner)
	if v == nil {
		return nil
	}
	c := *(v.(*Tavern))
	return &c
}

// TavernCount returns the number of taverns.
func TavernCount() int {
	return taverns.Size()
}

func validateName(name string) {
	if len(name) < MinNameLen || len(name) > MaxNameLen {
		panic("town: name must be 3 to 24 bytes")
	}
	for i := 0; i < len(name); i++ { // bounded by MaxNameLen
		c := name[i]
		if c < 0x20 || c > 0x7e {
			panic("town: name must be printable ASCII")
		}
	}
}
