import { describe, expect, it } from 'vitest';
import { businessPanel, seasonPanel } from '../src/ui/panels';
import type { SeasonJson, TavernJson, TownJson } from '../src/chain/reads';

const season: SeasonJson = { number: 1, state: 'active', endsAt: 0, potUgnot: 0, pubPotUgnot: 0, farmPotUgnot: 0, frozen: false, pubPotBps: 6000 };
const town = { hour: 9, day: 0, secondsPerGameHour: 60, pubs: 1, farms: 1, market: [], potUgnot: 1_400_000, season } as unknown as TownJson;
const farm: TavernJson = { owner: 'g1farm', role: 'farm', name: 'kola_hill_farm', goldCg: 24140, priceCg: 0, seats: 0, stock: 0, inv: [0, 37, 4, 0], crew: [], profitTodayCg: 0, crop: 0 };

describe('panels on the live chain', () => {
  it('season pot shows the live pot while the season runs', () => {
    const html = seasonPanel('g1me', { town, season }, '');
    expect(html).toContain('1.40');
  });

  it('does not say the spot is empty before the business is read', () => {
    const html = businessPanel('g1me', {}, '', '');
    expect(html).toContain('Reading your business');
    expect(html).not.toContain('spot on the street is empty');
  });

  it('says the spot is empty once the read found no business', () => {
    const html = businessPanel('g1me', { tavern: null, town }, '', '');
    expect(html).toContain('spot on the street is empty');
  });

  it('a farm shows the grain and hops in its store from inventory', () => {
    const html = businessPanel('g1farm', { tavern: farm, town }, '', '');
    expect(html).toMatch(/Grain in store<\/dt><dd>37/);
    expect(html).toMatch(/Hops in store<\/dt><dd>4/);
  });
});
