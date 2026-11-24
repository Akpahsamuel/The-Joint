package townmath

// Farm, Town Farm and ad constants.
const (
	CropGrain           = 0
	CropHops            = 1
	GrainPerPlotHour    = 3
	HopsPerPlotHour     = 2
	MaxFarmCatchUpHours = 24
	MaxFarmPlots        = 50
	MaxAdLevel          = 5
	AdLevelBps          = 500
	AdUnitCostCg        = 100
)

// Harvest returns the crop made by a farm and the stock after storing it.
// Hours are clamped to 0..MaxFarmCatchUpHours and plots to 0..MaxFarmPlots
// before multiplying, so nothing overflows. An unknown crop makes nothing.
// yieldBps is clamped to 0..20000. A negative stock counts as 0 and a
// negative storageCap means no room. Made is limited to the room left.
func Harvest(plots int64, crop int, hours, stock, storageCap, yieldBps int64) (made, stockAfter int64) {
	plots = clamp(plots, 0, MaxFarmPlots)
	hours = clamp(hours, 0, MaxFarmCatchUpHours)
	if stock < 0 {
		stock = 0
	}
	rate := int64(0)
	if crop == CropGrain {
		rate = GrainPerPlotHour
	} else if crop == CropHops {
		rate = HopsPerPlotHour
	}
	gross := plots * rate * hours
	made = MulBps(gross, clamp(yieldBps, 0, 2*BpsOne))
	room := storageCap - stock
	if room < 0 {
		room = 0
	}
	made = min64(made, room)
	return made, stock + made
}

// TownFarmSellCg is what the Town Farm pays a player for one unit of a good
// (market price lifted by sellBps, which is clamped to 10000..30000). At
// least 1.
func TownFarmSellCg(marketCg, sellBps int64) int64 {
	v := MulBps(marketCg, clamp(sellBps, BpsOne, 3*BpsOne))
	if v < 1 {
		return 1
	}
	return v
}

// TownFarmBuyCg is what a player pays the Town Farm for one unit of a good
// (market price cut by buyBps, which is clamped to 1000..10000). At least 1.
func TownFarmBuyCg(marketCg, buyBps int64) int64 {
	v := MulBps(marketCg, clamp(buyBps, BpsOne/10, BpsOne))
	if v < 1 {
		return 1
	}
	return v
}

// Capped returns how much of amount still fits under limit given used so far.
// Never negative and never more than amount.
func Capped(amount, limit, used int64) int64 {
	if amount <= 0 {
		return 0
	}
	room := limit - used
	if room <= 0 {
		return 0
	}
	return min64(amount, room)
}

// AdWeightBps is the customer-draw weight of a tavern ad level, in bps.
func AdWeightBps(level int64) int64 {
	return BpsOne + clamp(level, 0, MaxAdLevel)*AdLevelBps
}

// AdCostCg is the gold cost of running an ad level for the given hours.
func AdCostCg(level, hours int64) int64 {
	return clamp(level, 0, MaxAdLevel) * clamp(hours, 0, 24) * AdUnitCostCg
}
