// THROWAWAY harness: opens the built page in headless Chrome, funds the page's fresh address on the LOCAL chain.
import { chromium } from 'playwright-core';
import { spawn, execFileSync } from 'node:child_process';
const [town, kb, funder] = [process.env.TOWN, process.env.KB, process.env.FUNDER];
const preview = spawn('npx', ['vite', 'preview', '--port', '4173', '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage();
page.on('console', (m) => { if (m.type() === 'error') console.log('[console.error]', m.text().slice(0, 200)); });
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 200)));
await page.goto(`http://localhost:4173/?town=${encodeURIComponent(town)}`);
let funded = false;
for (let i = 0; i < 80; i++) {
  const t = await page.textContent('#out');
  const m = t.match(/waiting for the harness to fund (g1\w+)/);
  if (m && !funded) {
    funded = true;
    const o = execFileSync('sh', ['-c', `echo throwaway-pass | gnokey maketx send -send 50000000000ugnot -to ${m[1]} -gas-fee 1000000ugnot -gas-wanted 3000000 -broadcast -chainid dev -remote tcp://127.0.0.1:26657 -home ${kb} -insecure-password-stdin ${funder} 2>&1 | grep -E "OK!|rror"`], { encoding: 'utf8' });
    console.log('fund:', o.trim());
  }
  if (t.includes('DONE') || t.includes('FAILED')) break;
  await new Promise((r) => setTimeout(r, 500));
}
console.log('--- page output ---\n' + (await page.textContent('#out')));
await browser.close(); preview.kill();
