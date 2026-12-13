import { describe, expect, it, vi } from 'vitest';
import { retryDelayMs, withTimeout } from '../src/chain/timeout';
import { businessPanel } from '../src/ui/panels';

describe('chain read timeout', () => {
  it('passes a fast answer through', async () => {
    await expect(withTimeout(Promise.resolve(7), 1000)).resolves.toBe(7);
  });

  it('gives up on a hung request', async () => {
    vi.useFakeTimers();
    const p = withTimeout(new Promise<number>(() => {}), 10_000, 'reading the town');
    const check = expect(p).rejects.toThrow('reading the town timed out after 10s');
    await vi.advanceTimersByTimeAsync(10_000);
    await check;
    vi.useRealTimers();
  });

  it('passes a failure through unchanged', async () => {
    await expect(withTimeout(Promise.reject(new Error('502')), 1000)).rejects.toThrow('502');
  });

  it('waits longer between retries, up to 30s', () => {
    expect([0, 1, 2, 3, 10].map(retryDelayMs)).toEqual([5000, 10000, 20000, 30000, 30000]);
  });
});

describe('business screen while the town is unreachable', () => {
  it('says the town cannot be reached and offers no new business', () => {
    const html = businessPanel('g1me', { offline: true }, '', '');
    expect(html).toContain('The town cannot be reached right now.');
    expect(html).not.toContain('Your spot on the street is empty');
    expect(html).not.toMatch(/class="row big"/);
  });
});
