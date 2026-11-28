import type { SeasonJson } from './reads';

/**
 * The season pot to show players. The realm fills season.potUgnot only at FreezeSeason; while a
 * season runs, the pot is the town's live potUgnot (PotNow).
 */
export function shownPotUgnot(livePotUgnot: number | undefined, season: SeasonJson | null | undefined): number {
  if (season && !season.error && (season.frozen || season.state === 'frozen')) return season.potUgnot ?? 0;
  return livePotUgnot ?? 0;
}
