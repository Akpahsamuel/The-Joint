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

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('[data-action="create-pub"]').waitFor({ timeout: 60_000 });
  const afterReload = await page.locator('.handle').textContent();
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
  await page.locator('[data-action="create-pub"]').waitFor({ timeout: 60_000 });
  log('logged in again');

  console.log('E2E_OK');
} catch (err) {
  console.error('E2E_FAIL', String(err).slice(0, 500));
  const body = (await page.textContent('body').catch(() => '')).slice(0, 2000);
  console.error('--- body snippet ---\n' + body);
  process.exitCode = 1;
} finally {
  await browser.close();
}
