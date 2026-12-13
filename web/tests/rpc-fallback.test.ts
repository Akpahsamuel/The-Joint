import { describe, expect, it, vi } from 'vitest';
import { fallbackProvider, isTransportError, rpcUrlList } from '../src/chain/fallback';

type Fake = { url: string; getBalance: (a: string) => Promise<string> };

function fakeFactory(behaviour: Record<string, (() => Promise<string>) | 'connect-fails'>) {
  const created: string[] = [];
  const create = vi.fn(async (url: string): Promise<Fake> => {
    created.push(url);
    const b = behaviour[url];
    if (b === 'connect-fails') throw new Error('Bad status on response: 502');
    return { url, getBalance: async () => (b ? b() : `ok from ${url}`) };
  });
  return { create, created };
}

describe('isTransportError', () => {
  it('treats gateway, network and timeout failures as transport errors', () => {
    expect(isTransportError(new Error('Bad status on response: 502'))).toBe(true);
    expect(isTransportError(new Error('Bad status on response: 503'))).toBe(true);
    expect(isTransportError(new Error('Bad status on response: 429'))).toBe(true);
    expect(isTransportError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isTransportError(new TypeError('NetworkError when attempting to fetch resource.'))).toBe(true);
    expect(isTransportError(new TypeError('Load failed'))).toBe(true);
    expect(isTransportError(new Error('reading the town timed out after 10s'))).toBe(true);
  });

  it('does not treat game or chain rule errors as transport errors', () => {
    expect(isTransportError(new Error('VM panic: town: not enough gold'))).toBe(false);
    expect(isTransportError(new Error('Bad status on response: 404'))).toBe(false);
    expect(isTransportError(new Error('invalid sequence'))).toBe(false);
  });
});

describe('rpcUrlList', () => {
  it('puts the primary first and drops duplicates and blanks', () => {
    expect(rpcUrlList('https://a', ' https://b , https://a,,https://c ')).toEqual(['https://a', 'https://b', 'https://c']);
  });
});

describe('fallbackProvider', () => {
  it('moves to the next RPC when a call gets a 502', async () => {
    const { create } = fakeFactory({
      'https://a': async () => {
        throw new Error('Bad status on response: 502');
      },
    });
    const p = await fallbackProvider<Fake>(['https://a', 'https://b'], create);
    await expect(p.getBalance('g1x')).resolves.toBe('ok from https://b');
  });

  it('does not retry a game error on another RPC', async () => {
    const bCalled = vi.fn(async () => 'should not run');
    const { create } = fakeFactory({
      'https://a': async () => {
        throw new Error('VM panic: town: not enough gold');
      },
      'https://b': bCalled,
    });
    const p = await fallbackProvider<Fake>(['https://a', 'https://b'], create);
    await expect(p.getBalance('g1x')).rejects.toThrow('not enough gold');
    expect(bCalled).not.toHaveBeenCalled();
  });

  it('uses the next RPC when the first one cannot be reached at connect', async () => {
    const { create } = fakeFactory({ 'https://a': 'connect-fails' });
    const p = await fallbackProvider<Fake>(['https://a', 'https://b'], create);
    await expect(p.getBalance('g1x')).resolves.toBe('ok from https://b');
  });

  it('keeps using the RPC that worked for later calls', async () => {
    let aCalls = 0;
    const { create } = fakeFactory({
      'https://a': async () => {
        aCalls++;
        throw new TypeError('Failed to fetch');
      },
    });
    const p = await fallbackProvider<Fake>(['https://a', 'https://b'], create);
    await p.getBalance('g1x');
    await p.getBalance('g1x');
    expect(aCalls).toBe(1);
  });

  it('reports the last error when every RPC fails', async () => {
    const fail = async () => {
      throw new Error('Bad status on response: 502');
    };
    const { create } = fakeFactory({ 'https://a': fail, 'https://b': fail });
    const p = await fallbackProvider<Fake>(['https://a', 'https://b'], create);
    await expect(p.getBalance('g1x')).rejects.toThrow('502');
  });

  it('fails at connect only when no RPC can be reached', async () => {
    const { create } = fakeFactory({ 'https://a': 'connect-fails', 'https://b': 'connect-fails' });
    await expect(fallbackProvider<Fake>(['https://a', 'https://b'], create)).rejects.toThrow('502');
  });
});
