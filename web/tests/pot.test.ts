import { describe, expect, it } from 'vitest';
import { shownPotUgnot } from '../src/chain/pot';
import type { SeasonJson } from '../src/chain/reads';

const season = (over: Partial<SeasonJson> = {}): SeasonJson => ({
  number: 1,
  state: 'active',
  endsAt: 0,
  potUgnot: 0,
  pubPotUgnot: 0,
  farmPotUgnot: 0,
  frozen: false,
  pubPotBps: 6000,
  ...over,
});

describe('shownPotUgnot', () => {
  it('uses the live pot while a season runs (season.potUgnot is only set at freeze)', () => {
    expect(shownPotUgnot(1_400_000, season())).toBe(1_400_000);
  });
  it('uses the frozen snapshot once the season is frozen', () => {
    expect(shownPotUgnot(0, season({ frozen: true, state: 'frozen', potUgnot: 9_000_000 }))).toBe(9_000_000);
  });
  it('is 0 when nothing is known', () => {
    expect(shownPotUgnot(undefined, null)).toBe(0);
  });
});
