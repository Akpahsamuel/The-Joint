import { describe, expect, it } from 'vitest';
import { crewPanel, myVillagers } from '../src/ui/panels';
import type { VillagerJson } from '../src/chain/reads';

const v = (id: string, owner: string): VillagerJson => ({ id, owner, jobName: 'barkeep', moodName: 'happy', needs: { thirst: 10, fun: 50, energy: 80 } });

describe('crew screen picks villagers without typing an id', () => {
  it('shows a way to the shop when you own no villagers', () => {
    const html = crewPanel('g1me', { crew: { owner: 'g1me', crew: [] }, villagers: [], owned: { offset: 0, count: 0, total: 0, villagers: [] } }, '');
    expect(html).toContain('You have no villagers yet.');
    expect(html).toContain('data-goto="shop"');
    expect(html).not.toContain('name="villager-id"');
  });

  it('lists only your villagers, each with its own buttons', () => {
    const owned = { offset: 0, count: 3, total: 3, villagers: [v('1', 'g1me'), v('2', 'g1other'), v('3', 'g1me')] };
    const html = crewPanel('g1me', { crew: { owner: 'g1me', crew: ['3'] }, villagers: [v('3', 'g1me')], owned }, '');
    expect(html).toContain('Villager #1');
    expect(html).toContain('Villager #3');
    expect(html).not.toContain('Villager #2');
    expect(html).toContain('data-action="assign-villager" data-id="1"');
    expect(html).toContain('data-action="buy-round" data-id="3"');
    expect(html).toContain('data-action="unassign-villager" data-id="3"');
    expect(html).not.toContain('data-action="assign-villager" data-id="3"');
  });

  it('blocks a 4th villager when all 3 places are taken', () => {
    const mine = ['1', '2', '3', '4'].map((id) => v(id, 'g1me'));
    const html = crewPanel('g1me', { crew: { owner: 'g1me', crew: ['1', '2', '3'] }, villagers: mine.slice(0, 3), owned: { offset: 0, count: 4, total: 4, villagers: mine } }, '');
    expect(html).toMatch(/data-action="assign-villager" data-id="4"\s+disabled/);
  });

  it('does not list a villager twice when pages overlap', () => {
    const owned = { offset: 0, count: 2, total: 2, villagers: [v('5', 'g1me'), v('5', 'g1me')] };
    expect(myVillagers('g1me', { owned }).map((x) => x.id)).toEqual(['5']);
  });
});
