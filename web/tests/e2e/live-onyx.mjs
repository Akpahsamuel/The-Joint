#!/usr/bin/env node
/**
 * Drive the live Onyx web app. Does not start servers.
 * Env: APP_URL (required), HANDLE, FARM_HANDLE, PASSWORD, EMAIL, SHOT_DIR, CHROME_PATH
 * LIVE_RESUME=1 logs in as those handles and walks the city. It does not sign up or buy.
 * Handles and the password are never hard-coded. Screenshots go to SHOT_DIR.
 * Avoids page.evaluate (the app CSP blocks unsafe-eval).
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const APP = process.env.APP_URL;
const HANDLE = process.env.HANDLE;
const FARM = process.env.FARM_HANDLE;
const RESUME = process.env.LIVE_RESUME === '1';
const PASSWORD = process.env.PASSWORD || (RESUME ? '' : Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2, 8));
const EMAIL = process.env.EMAIL || '';
const SHOT = process.env.SHOT_DIR || path.join(process.cwd(), 'live-shots');
const CHROME =
  process.env.CHROME_PATH ||
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

if (!APP || !HANDLE || !FARM || (RESUME && !PASSWORD)) {
  console.error(RESUME ? 'Need APP_URL, HANDLE, FARM_HANDLE, PASSWORD' : 'Need APP_URL, HANDLE, FARM_HANDLE');
  process.exit(2);
}
fs.mkdirSync(SHOT, { recursive: true });
fs.writeFileSync(
  path.join(SHOT, 'accounts.txt'),
  `handle=${HANDLE}\nfarm=${FARM}\npassword=${PASSWORD}\n`,
  { mode: 0o600 },
);

function log(msg) {
  console.log(`[live] ${msg}`);
}

async function shot(page, name) {
  const file = path.join(SHOT, name);
  await page.screenshot({ path: file, fullPage: false });
  log('shot ' + name);
}

async function statusText(page) {
  return (await page.locator('#status').textContent().catch(() => '')) ?? '';
}

async function waitStatus(page, re, timeout = 180_000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const t = await statusText(page);
    if (re.test(t)) return t.trim();
    await page.waitForTimeout(500);
  }
  throw new Error(`timeout waiting for status ${re}; last="${await statusText(page)}"`);
}

async function waitIdle(page, timeout = 90_000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const pending = /Waiting for the chain/i.test(await statusText(page));
    const btn = page.locator('button[data-action]').first();
    const disabled = await btn.isDisabled().catch(() => true);
    if (!pending && !disabled) return;
    await page.waitForTimeout(250);
  }
  throw new Error('actions stayed disabled');
}

const gasLog = [];
function noteGas(label, raw) {
  const gas = /"gas_used"\s*:\s*"?(\d+)/i.exec(raw)?.[1] || /GasUsed"\s*:\s*"?(\d+)/.exec(raw)?.[1] || '';
  const height = /"height"\s*:\s*"?(\d+)/i.exec(raw)?.[1] || '';
  if (!gas && !height) return;
  gasLog.push({ label, gas, height });
  log(`gas ${label} used=${gas || '?'} height=${height || '?'}`);
}

async function loginAs(page, handle) {
  await page.click('#btn-login');
  await page.locator('input[name="id"]').waitFor({ state: 'visible', timeout: 30_000 });
  await page.fill('input[name="id"]', handle);
  await page.fill('input[name="password"]', PASSWORD);
  const loginSubmit = page.getByRole('button', { name: 'Log in' });
  await loginSubmit.waitFor({ state: 'visible', timeout: 30_000 });
  await page.waitForTimeout(300);
  await loginSubmit.click({ force: true, timeout: 30_000 });
  await page.locator('[data-tab="business"]').waitFor({ timeout: 90_000 });
  log('logged in as ' + handle);
}

async function panelText(page) {
  return ((await page.locator('#panel').innerText().catch(() => '')) ?? '').replace(/\s+/g, ' ').slice(0, 500);
}

async function doorText(page) {
  return ((await page.locator('#door-text').textContent().catch(() => '')) ?? '').trim();
}

/** Click a ground point on the open town map. Canvas is 900px; the city is 210 units. */
async function clickMap(page, x, z) {
  const canvas = 900;
  const scale = canvas / 220;
  const px = canvas / 2 + x * scale;
  const py = canvas / 2 + z * scale;
  const box = await page.locator('#bigmap-canvas').boundingBox();
  if (!box) throw new Error('map canvas has no box');
  await page.locator('#bigmap-canvas').click({
    position: { x: (px / canvas) * box.width, y: (py / canvas) * box.height },
  });
}

async function resume(page) {
  await page.route('**/signup', (route) => route.abort());
  await page.route('**/signup/**', (route) => route.abort());
  await page.goto(APP, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await loginAs(page, HANDLE);
  await page.locator('#stage canvas').waitFor({ timeout: 45_000 });
  await page.locator('#stage').click();
  await page.keyboard.down('s');
  await page.waitForTimeout(400);
  await page.keyboard.up('s');
  await page.keyboard.down('w');
  await page.waitForTimeout(450);
  await page.keyboard.up('w');
  const startDoor = Date.now();
  let door = '';
  while (Date.now() - startDoor < 20_000) {
    door = await doorText(page);
    if (/lagoon_bar/i.test(door)) break;
    await page.waitForTimeout(300);
  }
  log('own door: ' + door);
  await shot(page, 'h-joint-street.png');
  await page.keyboard.press('KeyE');
  await page.locator('#inside').waitFor({ state: 'visible', timeout: 15_000 });
  await page.waitForTimeout(1200);
  log('interior open');
  await shot(page, 'h-interior.png');
  await page.click('#btn-leave');
  await page.locator('#inside').waitFor({ state: 'hidden', timeout: 10_000 });

  await page.click('#btn-map');
  await page.locator('#bigmap-canvas').waitFor({ timeout: 15_000 });
  await page.waitForTimeout(600);
  await shot(page, 'h-map.png');
  await page.click('#btn-map-close');
  // Straight to the farm door cuts through houses. These points stay on open ground.
  const farmWay = [[-23, -17], [-10, 5], [-10, 29], [-10, 30], [-10, 31], [-10, 32], [-10, 33], [-10, 34], [-10, 35], [-10, 36], [-10, 37], [-10, 38], [-10, 39], [-9, 39], [-8, 39], [-7, 39], [-6, 39], [-6, 45]];
  let from = { x: -23.5, z: -16.9 };
  for (const [x, z] of farmWay) {
    await page.click('#btn-map');
    await page.locator('#bigmap').waitFor({ state: 'visible', timeout: 10_000 });
    await clickMap(page, x, z);
    const dist = Math.hypot(x - from.x, z - from.z);
    await page.waitForTimeout(Math.round((dist / 8) * 1000) + 1800);
    from = { x, z };
  }
  const walkStart = Date.now();
  let farmDoor = '';
  while (Date.now() - walkStart < 15_000) {
    farmDoor = await doorText(page);
    if (/kola_hill_farm/i.test(farmDoor)) break;
    await page.waitForTimeout(400);
  }
  log('farm door after walk: ' + farmDoor);
  await shot(page, 'h-farm-door.png');
  if (!/kola_hill_farm/i.test(farmDoor)) throw new Error('did not reach the farm door: ' + farmDoor);
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(2500);
  const visit = await panelText(page);
  log('visit card: ' + visit);
  await shot(page, 'h-visit.png');

  await page.click('[data-tab="season"]');
  await page.waitForTimeout(2000);
  log('season boards: ' + (await panelText(page)));
  await shot(page, 'h-season.png');

  await page.click('[data-tab="settings"]');
  await page.click('#btn-logout');
  await page.locator('#btn-login').waitFor({ timeout: 30_000 });
  log('logged out');
  await loginAs(page, HANDLE);
  await page.click('[data-tab="business"]');
  await page.waitForTimeout(1500);
  log('after re-login: ' + (await panelText(page)));
  await shot(page, 'i-relogin.png');

  await page.click('[data-tab="settings"]');
  await page.click('#btn-logout');
  await page.locator('#btn-login').waitFor({ timeout: 30_000 });
  await loginAs(page, FARM);
  await page.locator('#stage canvas').waitFor({ timeout: 45_000 });
  await page.waitForTimeout(1500);
  log('farm player door: ' + (await doorText(page)));
  log('farm panel: ' + (await panelText(page)));
  await shot(page, 'h-farm-player.png');
  await page.click('[data-tab="settings"]');
  await page.click('#btn-logout');
  await page.locator('#btn-spectator').waitFor({ timeout: 30_000 });
  await page.click('#btn-spectator');
  await page.locator('#stage canvas').waitFor({ timeout: 45_000 });
  await page.waitForTimeout(2000);
  await page.locator('#stage').click();
  await page.keyboard.down('w');
  await page.waitForTimeout(1200);
  await page.keyboard.up('w');
  await page.keyboard.down('a');
  await page.waitForTimeout(800);
  await page.keyboard.up('a');
  log('spectator walking');
  await shot(page, 'j-spectator.png');
  const spec = ((await page.locator('body').innerText()) ?? '').replace(/\s+/g, ' ').slice(0, 400);
  log('spectator text: ' + spec);
}

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)));
page.on('console', (m) => {
  if (m.type() === 'error') console.log('[console.error]', m.text().slice(0, 300));
});
page.on('response', async (res) => {
  const req = res.request();
  if (req.method() !== 'POST') return;
  const post = req.postData() || '';
  if (!/broadcast_tx|abci_query|call/i.test(post) && !res.url().includes('onyx')) return;
  let body = '';
  try {
    body = await res.text();
  } catch {
    return;
  }
  if (!/gas_used|GasUsed/i.test(body)) return;
  const label = /CreateTavern|CreateFarm|SetPrice|Hire|Settle|BuyGood|SellGood|SetCrop|BuyItem|ListGoods/.exec(post)?.[0] || 'tx';
  noteGas(label, body.slice(0, 4000));
});

async function signup(page, handle, email) {
  await page.click('#btn-username');
  await page.fill('input[name="handle"]', handle);
  if (email) await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', PASSWORD);
  log('signup ' + handle);
  await page.click('button[type="submit"]');
}

async function dripArrived(page) {
  const start = Date.now();
  let drip = '';
  while (Date.now() - start < 90_000) {
    drip = (await page.locator('#drip-status').textContent().catch(() => '')) ?? '';
    if (/arrived|funded/i.test(drip)) return drip.trim();
    await page.waitForTimeout(500);
  }
  throw new Error('drip did not arrive: ' + drip);
}

try {
  if (RESUME) {
    await resume(page);
    console.log('LIVE_OK');
  } else {
  await page.goto(APP, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.locator('#stage canvas').waitFor({ timeout: 45_000 });
  await page.waitForTimeout(2500);
  const landing = (await page.locator('body').innerText()).slice(0, 500);
  log('landing text: ' + landing.replace(/\s+/g, ' ').slice(0, 240));
  await shot(page, '01-landing.png');

  await signup(page, HANDLE, EMAIL);
  await page.locator('[data-action="create-pub"]').waitFor({ timeout: 180_000 });
  log('signed up');
  const drip = await dripArrived(page);
  log('drip: ' + drip);
  await page.click('[data-tab="shop"]');
  const bal = ((await page.locator('#gnot-balance').textContent().catch(() => '')) ?? '').trim();
  const addr1 = ((await page.locator('#shop-addr').textContent().catch(() => '')) ?? '').trim();
  log('player1 ' + addr1 + ' ' + bal);
  await shot(page, '02-signed-up.png');

  await page.click('[data-tab="business"]');
  await page.click('[data-action="create-pub"]');
  log('create-pub → ' + (await waitStatus(page, /Done on chain|town:|That action/i)));
  await waitIdle(page);
  await page.click('[data-action="set-price"]');
  log('set-price → ' + (await waitStatus(page, /Done on chain|town:|That action/i)));
  await waitIdle(page);
  await page.click('[data-action="hire"]');
  log('hire → ' + (await waitStatus(page, /Done on chain|town:|That action/i)));
  await waitIdle(page);
  await page.click('[data-action="settle"]');
  log('settle → ' + (await waitStatus(page, /Done on chain|town:|That action/i, 180_000)));
  await waitIdle(page);
  await shot(page, '03-joint.png');

  await page.click('[data-tab="market"]');
  await page.locator('input[name="buy-qty"]').waitFor({ timeout: 30_000 });
  await page.fill('input[name="buy-qty"]', '1');
  await page.click('[data-action="buy-good"][data-good="1"]');
  log('buy-grain → ' + (await waitStatus(page, /Done on chain|town:|That action/i, 180_000)));
  await waitIdle(page);
  await shot(page, '04-market-buy.png');

  await page.click('[data-tab="season"]');
  await page.waitForTimeout(1500);
  const season1 = ((await page.locator('#panel').innerText().catch(() => '')) ?? '').replace(/\s+/g, ' ').slice(0, 400);
  log('season after joint: ' + season1);
  await shot(page, '05-season.png');

  await page.click('[data-tab="settings"]');
  await page.click('#btn-logout');
  await page.locator('#btn-username').waitFor({ timeout: 30_000 });
  log('logged out after player 1');

  await signup(page, FARM, '');
  await page.locator('[data-action="create-farm"]').waitFor({ timeout: 180_000 });
  const drip2 = await dripArrived(page);
  log('farm drip: ' + drip2);
  await page.click('[data-tab="shop"]');
  const addr2 = ((await page.locator('#shop-addr').textContent().catch(() => '')) ?? '').trim();
  log('player2 ' + addr2);
  await page.click('[data-tab="business"]');
  await page.click('[data-action="create-farm"]');
  log('create-farm → ' + (await waitStatus(page, /Done on chain|town:|That action/i)));
  await waitIdle(page);
  await page.locator('[data-action="set-crop"][data-crop="0"]').waitFor({ timeout: 60_000 });
  await page.click('[data-action="set-crop"][data-crop="0"]');
  log('set-crop → ' + (await waitStatus(page, /Done on chain|town:|That action/i)));
  await waitIdle(page);
  await page.click('[data-action="settle"]');
  log('farm settle → ' + (await waitStatus(page, /Done on chain|town:|That action/i, 180_000)));
  await waitIdle(page);
  await page.fill('input[name="sell-qty"]', '1');
  await page.click('[data-action="sell-good"][data-good="1"]');
  log('sell-grain → ' + (await waitStatus(page, /Done on chain|town:|That action/i, 180_000)));
  await waitIdle(page);
  await shot(page, '06-farm.png');

  await page.click('[data-tab="settings"]');
  await page.click('#btn-logout');
  await page.locator('#btn-login').waitFor({ timeout: 30_000 });
  await page.click('#btn-login');
  await page.locator('input[name="id"]').waitFor({ state: 'visible', timeout: 30_000 });
  await page.fill('input[name="id"]', HANDLE);
  await page.fill('input[name="password"]', PASSWORD);
  const loginSubmit = page.getByRole('button', { name: 'Log in' });
  await loginSubmit.waitFor({ state: 'visible', timeout: 30_000 });
  await page.waitForTimeout(300);
  await loginSubmit.click({ force: true, timeout: 30_000 });
  await page.locator('[data-tab="business"]').waitFor({ timeout: 90_000 });
  log('logged back in as ' + HANDLE);
  await shot(page, '07-relogin.png');

  await page.click('[data-tab="shop"]');
  await page.click('[data-action="buy-item"][data-item="neon"]');
  log('buy-neon → ' + (await waitStatus(page, /Done on chain|town:|That action/i, 180_000)));
  await waitIdle(page);
  const balAfter = ((await page.locator('#gnot-balance').textContent().catch(() => '')) ?? '').trim();
  log('balance after neon: ' + balAfter);
  await shot(page, '08-neon.png');

  await page.locator('#stage canvas').waitFor({ timeout: 45_000 });
  await page.waitForTimeout(3000);
  const prompt = page.locator('#door-prompt');
  const promptOpen = await prompt.isVisible().catch(() => false);
  const promptText = promptOpen ? ((await page.locator('#door-text').textContent()) ?? '').trim() : '';
  log('door prompt visible=' + promptOpen + ' text=' + promptText);
  if (promptOpen) {
    await page.click('#btn-enter');
    await page.waitForTimeout(1500);
  } else {
    await page.locator('#stage').click();
    await page.keyboard.press('KeyE');
    await page.waitForTimeout(1000);
  }
  const inside = await page.locator('#inside').isVisible().catch(() => false);
  log('interior visible=' + inside);
  await shot(page, '09-door.png');
  // The interior covers the map button. Leave the street HUD first.
  if (inside) {
    await page.click('#btn-leave');
    await page.locator('#inside').waitFor({ state: 'hidden', timeout: 10_000 });
  }

  await page.click('#btn-map');
  await page.locator('#bigmap-canvas').waitFor({ timeout: 15_000 });
  await page.waitForTimeout(500);
  await shot(page, '10-map.png');
  await page.click('#btn-map-close');

  await page.click('[data-tab="season"]');
  await page.waitForTimeout(2000);
  const season2 = ((await page.locator('#panel').innerText().catch(() => '')) ?? '').replace(/\s+/g, ' ').slice(0, 500);
  log('season after neon: ' + season2);
  await shot(page, '11-season-boards.png');

  await page.click('[data-tab="settings"]');
  await page.click('#btn-logout');
  await page.locator('#btn-spectator').waitFor({ timeout: 30_000 });
  await page.click('#btn-spectator');
  await page.locator('#stage canvas').waitFor({ timeout: 45_000 });
  await page.waitForTimeout(2500);
  await page.locator('#stage').click();
  await page.keyboard.down('w');
  await page.waitForTimeout(1200);
  await page.keyboard.up('w');
  log('spectator walking');
  await shot(page, '12-spectator.png');

  fs.writeFileSync(path.join(SHOT, 'gas.json'), JSON.stringify({ addr1, addr2, gasLog }, null, 2));
  log('GAS_JSON ' + path.join(SHOT, 'gas.json'));
  console.log('LIVE_OK');
  }
} catch (err) {
  console.error('LIVE_FAIL', String(err).slice(0, 800));
  await shot(page, 'fail.png').catch(() => {});
  const body = (await page.locator('body').innerText().catch(() => '')).slice(0, 1500);
  console.error('--- body ---\n' + body);
  process.exitCode = 1;
} finally {
  await browser.close();
}
