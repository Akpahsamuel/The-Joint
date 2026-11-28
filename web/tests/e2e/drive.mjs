#!/usr/bin/env node
/**
 * Playwright driver for the local e2e. Expects vite preview + account server up.
 * Env: APP_URL, HANDLE, PASSWORD, CHROME_PATH
 * Avoids page.evaluate / waitForFunction (CSP blocks unsafe-eval).
 */
import { chromium } from 'playwright-core';

const APP = process.env.APP_URL || 'http://127.0.0.1:4173';
const HANDLE = process.env.HANDLE || 'e2e_player';
const PASSWORD = process.env.PASSWORD || 'password1234';
const RPC_URL = process.env.RPC_URL || '';
const TOWN_PKG = process.env.TOWN_PKG || '';

/** Read a realm render path straight from the node (for diagnostics in the log). */
async function chainRender(path) {
  if (!RPC_URL || !TOWN_PKG) return '(no RPC_URL/TOWN_PKG)';
  try {
    const data = '0x' + Buffer.from(`${TOWN_PKG}:${path}`).toString('hex');
    const res = await fetch(`${RPC_URL}/abci_query?path=%22vm/qrender%22&data=${data}`);
    const j = await res.json();
    const b64 = j?.result?.response?.ResponseBase?.Data;
    return b64 ? Buffer.from(b64, 'base64').toString('utf8').slice(0, 600) : JSON.stringify(j).slice(0, 300);
  } catch (e) {
    return 'read failed: ' + String(e).slice(0, 120);
  }
}
const CHROME =
  process.env.CHROME_PATH ||
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function log(msg) {
  console.log(`[drive] ${msg}`);
}

async function statusText(page) {
  return (await page.locator('#status').textContent().catch(() => '')) ?? '';
}

async function waitStatus(page, re, timeout = 120_000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const t = await statusText(page);
    if (re.test(t)) return t;
    await page.waitForTimeout(500);
  }
  throw new Error(`timeout waiting for status ${re}; last="${await statusText(page)}"`);
}

/** Status flips to success before the panel repaints. Wait until actions are enabled again. */
async function waitIdle(page, timeout = 60_000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const pending = /Waiting for the chain/i.test(await statusText(page));
    const btn = page.locator('button[data-action]').first();
    const disabled = await btn.isDisabled().catch(() => true);
    if (!pending && !disabled) return;
    await page.waitForTimeout(200);
  }
  throw new Error('actions stayed disabled');
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 240)));
page.on('console', (m) => {
  if (m.type() === 'error') console.log('[console.error]', m.text().slice(0, 240));
});

try {
  await page.goto(APP, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  log('landed');

  await page.click('#btn-username');
  await page.fill('input[name="handle"]', HANDLE);
  await page.fill('input[name="password"]', PASSWORD);
  log('submitting signup (PoW may take a few seconds)');
  await page.click('button[type="submit"]');
  await page.locator('[data-action="create-pub"]').waitFor({ timeout: 180_000 });
  log('signed up / in play');

  // Poll drip line without eval
  {
    const start = Date.now();
    let drip = '';
    while (Date.now() - start < 60_000) {
      drip = (await page.locator('#drip-status').textContent().catch(() => '')) ?? '';
      if (/arrived|funded/i.test(drip)) break;
      await page.waitForTimeout(500);
    }
    log('drip line: ' + drip);
    if (!/arrived|funded/i.test(drip)) {
      throw new Error('drip did not arrive: ' + drip);
    }
  }

  await page.click('[data-action="create-pub"]');
  log('create-pub → ' + (await waitStatus(page, /Done on chain|town:|That action|Confirmed/i)));

  await page.click('[data-action="hire"]');
  log('hire → ' + (await waitStatus(page, /Done on chain|town:|That action|Confirmed/i)));

  await page.click('[data-action="set-price"]');
  log('set-price → ' + (await waitStatus(page, /Done on chain|town:|That action|Confirmed/i)));

  await page.click('[data-action="settle"]');
  log('settle → ' + (await waitStatus(page, /Done on chain|town:|That action|Confirmed/i, 180_000)));

  await page.click('[data-tab="market"]');
  await page.locator('input[name="buy-qty"]').waitFor({ timeout: 30_000 });
  await page.fill('input[name="buy-qty"]', '1');
  await page.click('[data-action="buy-good"][data-good="1"]');
  log('buy-good → ' + (await waitStatus(page, /Done on chain|town:|That action|Confirmed/i, 180_000)));

  await page.click('[data-tab="shop"]');
  await page.click('[data-action="buy-item"][data-item="pack"]');
  log('buy-pack → ' + (await waitStatus(page, /Done on chain|town:|That action|Confirmed/i, 180_000)));
  await page.locator('#minted-villager').waitFor({ timeout: 60_000 });
  const minted = (await page.locator('#minted-villager').textContent()) ?? '';
  const villagerId = /Minted villager\s+(\S+)/.exec(minted)?.[1];
  log('minted villager: ' + minted.trim());
  if (!villagerId || villagerId === 'yet.') throw new Error('pack did not show a villager id: ' + minted);

  await page.click('[data-tab="crew"]');
  await page.locator('input[name="villager-id"]').waitFor({ timeout: 30_000 });
  await page.fill('input[name="villager-id"]', villagerId);
  await page.click('[data-action="assign-villager"]');
  log('assign → ' + (await waitStatus(page, /Done on chain|town:|That action|Confirmed/i, 180_000)));
  await waitIdle(page);

  await page.locator('input[name="villager-id"]').waitFor({ state: 'visible', timeout: 30_000 });
  await page.fill('input[name="villager-id"]', villagerId);
  await page.click('[data-action="buy-round"]');
  log('buy-round → ' + (await waitStatus(page, /Done on chain|town:|That action|Confirmed/i, 180_000)));
  await waitIdle(page);

  await page.locator('input[name="villager-id"]').waitFor({ state: 'visible', timeout: 30_000 });
  await page.fill('input[name="villager-id"]', villagerId);
  await page.click('[data-action="day-off"]');
  log('day-off → ' + (await waitStatus(page, /Done on chain|town:|That action|Confirmed/i, 180_000)));

  await page.click('[data-tab="shop"]');
  await page.click('[data-action="buy-item"][data-item="neon"]');
  log('buy-neon → ' + (await waitStatus(page, /Done on chain|town:|That action|Confirmed/i, 180_000)));

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('[data-tab="business"]').waitFor({ timeout: 60_000 });
  const afterReload = await page.locator('.who').textContent();
  log('after reload handle: ' + afterReload);
  if (!afterReload?.includes(HANDLE)) throw new Error('vault restore failed');

  await page.click('[data-tab="settings"]');
  await page.click('#btn-logout');
  await page.locator('#btn-username').waitFor({ timeout: 30_000 });
  log('logged out');

  await page.click('#btn-login');
  await page.locator('input[name="id"]').waitFor({ state: 'visible', timeout: 30_000 });
  await page.fill('input[name="id"]', HANDLE);
  await page.fill('input[name="password"]', PASSWORD);
  // Form can remount while the landing view settles; wait then force-click.
  const loginSubmit = page.getByRole('button', { name: 'Log in' });
  await loginSubmit.waitFor({ state: 'visible', timeout: 30_000 });
  await page.waitForTimeout(300);
  await loginSubmit.click({ force: true, timeout: 30_000 });
  await page.locator('[data-tab="business"]').waitFor({ timeout: 60_000 });
  log('logged in again');

  await page.click('[data-tab="settings"]');
  await page.click('#btn-logout');
  await page.locator('#btn-username').waitFor({ timeout: 30_000 });
  const farmHandle = `${HANDLE}f`.slice(0, 24);
  await page.click('#btn-username');
  await page.fill('input[name="handle"]', farmHandle);
  await page.fill('input[name="password"]', PASSWORD);
  log('farm signup ' + farmHandle);
  await page.click('button[type="submit"]');
  await page.locator('[data-action="create-farm"]').waitFor({ timeout: 180_000 });
  {
    const start = Date.now();
    let drip = '';
    while (Date.now() - start < 60_000) {
      drip = (await page.locator('#drip-status').textContent().catch(() => '')) ?? '';
      if (/arrived|funded/i.test(drip)) break;
      await page.waitForTimeout(500);
    }
    log('farm drip: ' + drip);
    if (!/arrived|funded/i.test(drip)) throw new Error('farm drip did not arrive: ' + drip);
  }
  await page.click('[data-action="create-farm"]');
  log('create-farm → ' + (await waitStatus(page, /Done on chain|town:|That action|Confirmed/i, 180_000)));
  await page.locator('[data-action="set-crop"][data-crop="1"]').waitFor({ timeout: 60_000 });
  await page.click('[data-action="set-crop"][data-crop="1"]');
  log('set-crop → ' + (await waitStatus(page, /Done on chain|town:|That action|Confirmed/i, 180_000)));

  // A farm scores only when it harvests (settles). Let at least one game hour
  // (60 s locally) grow, press Harvest now, then find the farm on the board.
  await waitIdle(page);
  const farmAddr = ((await page.locator('p.fine.mono').first().textContent()) ?? '').trim();
  log('farm before growing: ' + (await chainRender(`api/tavern/${farmAddr}`)));
  log('letting the crop grow for two game hours');
  await page.waitForTimeout(130_000);
  await page.click('[data-tab="business"]');
  await page.locator('[data-action="settle"]').waitFor({ timeout: 30_000 });
  await page.click('[data-action="settle"]');
  log('harvest → ' + (await waitStatus(page, /Done on chain|town:|That action|Confirmed/i, 180_000)));
  await waitIdle(page);
  log('farm after harvest: ' + (await chainRender(`api/tavern/${farmAddr}`)));
  log('chain farm board: ' + (await chainRender('api/topfarms')));
  {
    const start = Date.now();
    let farms = '';
    while (Date.now() - start < 60_000) {
      await page.click('[data-tab="season"]');
      await page.waitForTimeout(3000);
      const tables = page.locator('table.chalk.board');
      farms = ((await tables.count()) > 1 ? await tables.nth(1).innerText() : '') ?? '';
      if (/You \(/.test(farms)) break;
    }
    log('farm board: ' + farms.replace(/\s+/g, ' ').trim());
    if (!/You \(/.test(farms)) throw new Error('farm did not reach the farm board after Harvest now');
  }

  console.log('E2E_OK');
} catch (err) {
  console.error('E2E_FAIL', String(err).slice(0, 500));
  const body = (await page.textContent('body').catch(() => '')).slice(0, 2000);
  console.error('--- body snippet ---\n' + body);
  process.exitCode = 1;
} finally {
  await browser.close();
}
