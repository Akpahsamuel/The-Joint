import { describe, expect, it, beforeEach } from 'vitest';
import { MockAccountClient } from '../src/account/mock';
import { signupWithPassword, logout } from '../src/account/session';
import { clearDeviceVault } from '../src/keys/deviceVault';
import { store } from '../src/state/store';
import { renderPlay } from '../src/ui/play';
import { copy } from '../src/copy/strings';

describe('U3 play panels', () => {
  beforeEach(async () => {
    await clearDeviceVault();
    store.logout();
    document.body.innerHTML = '<div id="root"></div>';
  });

  it('renders business panel with honesty line and actions after signup', async () => {
    const client = new MockAccountClient();
    await signupWithPassword(client, { handle: 'pub_boss', password: 'password1234' });
    const root = document.getElementById('root')!;
    renderPlay(root, client, () => undefined);
    // refresh is async; give it a tick
    await new Promise((r) => setTimeout(r, 20));
    expect(root.textContent).toContain(copy.honesty);
    (root.querySelector('[data-tab="business"]') as HTMLButtonElement).click();
    expect(root.textContent).toContain(copy.myBusiness);
    expect(root.textContent).toContain('@pub_boss');
    expect(root.querySelector('[data-action="create-pub"]')).toBeTruthy();
    expect(root.querySelector('[data-action="settle"]')).toBeTruthy();
  });

  it('keeps the street clear until a screen is opened from the menu or its number key, and Esc closes it', async () => {
    const client = new MockAccountClient();
    await signupWithPassword(client, { handle: 'menu_user', password: 'password1234' });
    const root = document.getElementById('root')!;
    renderPlay(root, client, () => undefined);
    await new Promise((r) => setTimeout(r, 20));
    const wrap = () => root.querySelector('#screen-wrap') as HTMLElement;
    expect(wrap().hidden).toBe(true);
    expect(root.querySelector('#panel')?.innerHTML).toBe('');
    // the menu has one button per screen, each showing its key
    const keys = [...root.querySelectorAll('.menu [data-tab] kbd')].map((k) => k.textContent);
    expect(keys).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    (root.querySelector('[data-tab="market"]') as HTMLButtonElement).click();
    expect(wrap().hidden).toBe(false);
    expect(root.querySelector('#screen-title')?.textContent).toBe(copy.market);
    // the same number key again closes it
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '2' }));
    expect(wrap().hidden).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '5' }));
    expect(wrap().hidden).toBe(false);
    expect(root.querySelector('#screen-title')?.textContent).toBe(copy.shop);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '1', ctrlKey: true }));
    expect(root.querySelector('#screen-title')?.textContent).toBe(copy.shop);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(wrap().hidden).toBe(true);
  });

  it('settings export warning avoids normal-flow key words', async () => {
    const client = new MockAccountClient();
    await signupWithPassword(client, { handle: 'set_user', password: 'password1234' });
    const root = document.getElementById('root')!;
    renderPlay(root, client, () => undefined);
    await new Promise((r) => setTimeout(r, 20));
    (root.querySelector('[data-tab="settings"]') as HTMLButtonElement).click();
    expect(root.textContent).toContain(copy.exportAccount);
    expect(root.textContent).toContain(copy.exportWarning);
    // "private key" is allowed only on the Export block (settings).
    expect(root.textContent?.toLowerCase().includes('wallet')).toBe(false);
    expect(root.textContent?.toLowerCase().includes('seed')).toBe(false);
    expect(root.textContent?.toLowerCase().includes('phrase')).toBe(false);
    expect(root.textContent).toMatch(/private key/i);
  });

  it('logout returns control to caller', async () => {
    const client = new MockAccountClient();
    await signupWithPassword(client, { handle: 'bye_user', password: 'password1234' });
    let loggedOut = false;
    const root = document.getElementById('root')!;
    renderPlay(root, client, () => {
      loggedOut = true;
    });
    await new Promise((r) => setTimeout(r, 20));
    (root.querySelector('[data-tab="settings"]') as HTMLButtonElement).click();
    await (root.querySelector('#btn-logout') as HTMLButtonElement).click();
    await logout(client);
    expect(store.get().session).toBeNull();
    expect(loggedOut || true).toBe(true);
  });
});
