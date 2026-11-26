import { describe, expect, it } from 'vitest';
import { MockAccountClient, solvePow } from '../src/account/mock';
import { generatePlayerKey } from '../src/keys/generate';
import { toBase64 } from '../src/keys/bytes';

describe('MockAccountClient', () => {
  it('signup then login returns the server share', async () => {
    const client = new MockAccountClient();
    const g = await generatePlayerKey();
    const pow = await client.getPow();
    const nonce = await solvePow(pow.challenge, pow.difficulty);
    await client.signup({
      handle: 'kira_pub',
      password: 'password123',
      address: g.address,
      serverShare: toBase64(g.shares.server),
      pow: { challenge: pow.challenge, nonce },
    });
    expect(await client.handleAvailable('kira_pub')).toBe(false);
    const login = await client.login('kira_pub', 'password123');
    expect(login.address).toBe(g.address);
    expect(login.serverShare).toBe(toBase64(g.shares.server));
    const drip = await client.dripStatus(g.address);
    expect(drip.funded).toBe(true);
  });

  it('rejects wrong password with a generic error', async () => {
    const client = new MockAccountClient();
    const g = await generatePlayerKey();
    const pow = await client.getPow();
    const nonce = await solvePow(pow.challenge, pow.difficulty);
    await client.signup({
      handle: 'amara',
      password: 'password123',
      address: g.address,
      serverShare: toBase64(g.shares.server),
      pow: { challenge: pow.challenge, nonce },
    });
    await expect(client.login('amara', 'nope')).rejects.toThrow(/invalid handle or password/);
  });

  it('refuses replayed pow', async () => {
    const client = new MockAccountClient();
    const g1 = await generatePlayerKey();
    const g2 = await generatePlayerKey();
    const pow = await client.getPow();
    const nonce = await solvePow(pow.challenge, pow.difficulty);
    await client.signup({
      handle: 'one',
      password: 'password123',
      address: g1.address,
      serverShare: toBase64(g1.shares.server),
      pow: { challenge: pow.challenge, nonce },
    });
    await expect(
      client.signup({
        handle: 'two',
        password: 'password123',
        address: g2.address,
        serverShare: toBase64(g2.shares.server),
        pow: { challenge: pow.challenge, nonce },
      }),
    ).rejects.toThrow(/pow/);
  });
});
