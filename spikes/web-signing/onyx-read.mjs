// THROWAWAY: read-only check of the PUBLIC Onyx RPC from a real browser origin (no transactions, no keys used)
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
const preview = spawn('npx', ['vite', 'preview', '--port', '4174', '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const b = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const p = await b.newPage();
await p.goto('http://localhost:4174/?rpc=' + encodeURIComponent('https://rpc.onyx.testnets.gno.land:443'));
for (let i = 0; i < 40; i++) { const t = await p.textContent('#out'); if (t.includes('DONE') || t.includes('FAILED')) break; await new Promise((r) => setTimeout(r, 500)); }
console.log(await p.textContent('#out'));
await b.close(); preview.kill();
