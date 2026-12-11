// End-to-end test: serves the game, drives it in headless Chromium and checks
// that it boots without errors, renders, simulates, and that zoom/pan/tools work.
// Also writes screenshots to tests/e2e/out/ (pass --docs to refresh docs/ images).
//
//   npm run e2e            (CHROME=/path/to/chrome to override the browser)
import { chromium } from 'playwright-core';
import { mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { serve } from './server.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'tests', 'e2e', 'out');
const DOCS = process.argv.includes('--docs') ? join(ROOT, 'docs') : null;
const CHROME = process.env.CHROME || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);

let failures = 0;
const check = (cond, msg) => { console.log(`${cond ? '  ok  ' : '  FAIL'}  ${msg}`); if (!cond) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await mkdir(OUT, { recursive: true });
const { server, url } = await serve(ROOT);
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'] });
const shots = [];
const shot = async (page, name) => {
  const p = join(OUT, name + '.png'); await page.screenshot({ path: p }); shots.push(p);
  if (DOCS) await page.screenshot({ path: join(DOCS, name + '.png') });
};

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('requestfailed', (r) => errors.push('request failed: ' + r.url()));

  console.log('boot');
  await page.goto(url + '?seed=meadow', { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.antSim && window.antSim.renderer.frame > 5, null, { timeout: 30000 });
  check(await page.isVisible('#title h1'), 'title screen visible');
  await sleep(800);
  await shot(page, 'screenshot-title');
  await page.keyboard.press('Enter');
  await sleep(900);
  check(await page.evaluate(() => antSim.started && document.getElementById('title').classList.contains('gone')), 'any key starts the game');

  console.log('rendering');
  const colours = await page.evaluate(() => {
    const c = document.getElementById('world');
    const g = document.createElement('canvas'); g.width = 200; g.height = 120;
    const x = g.getContext('2d'); x.drawImage(c, 0, 0, 200, 120);
    const d = x.getImageData(0, 0, 200, 120).data; const set = new Set();
    for (let i = 0; i < d.length; i += 4) set.add((d[i] >> 3) << 10 | (d[i + 1] >> 3) << 5 | (d[i + 2] >> 3));
    return set.size;
  });
  check(colours > 150, `canvas renders a detailed scene (${colours} distinct colours)`);

  console.log('simulation (real-time loop)');
  const s0 = await page.evaluate(() => antSim.getStats());
  await page.keyboard.press('3'); // 4x speed
  await sleep(6000);
  const s1 = await page.evaluate(() => antSim.getStats());
  check(s1.tick > s0.tick + 600, `ticks advance in real time (${s0.tick} -> ${s1.tick})`);
  check(s1.ants > 150, `ants emerged from the nest (${s1.ants})`);
  await page.evaluate(() => antSim.sim.run(3000)); // fast-forward so trails form
  await sleep(2500);
  const s2 = await page.evaluate(() => antSim.getStats());
  check(s2.delivered > s1.delivered && s2.delivered > 20, `food is delivered to the nest (${s1.delivered} -> ${s2.delivered})`);
  await page.keyboard.press('1');

  console.log('fps');
  await sleep(3000);
  const fps1 = await page.evaluate(() => antSim.fps);
  check(fps1 > 30, `fps at 1x with ${s2.ants} ants: ${fps1.toFixed(1)}`);

  console.log('camera');
  const z0 = await page.evaluate(() => antSim.camera.zoom);
  await page.keyboard.press('='); await sleep(700);
  const z1 = await page.evaluate(() => antSim.camera.zoom);
  check(z1 > z0, `+ zooms in (${z0.toFixed(2)} -> ${z1.toFixed(2)})`);
  await page.mouse.move(700, 450);
  await page.mouse.wheel(0, 300); await sleep(700);
  const z2 = await page.evaluate(() => antSim.camera.zoom);
  check(z2 < z1, `mouse wheel zooms out (${z1.toFixed(2)} -> ${z2.toFixed(2)})`);
  await page.click('[data-action="fit"]'); await sleep(900);
  const fit = await page.evaluate(() => ({ z: antSim.camera.zoom, f: antSim.camera.fitZoom, r: antSim.camera.viewRect(), w: antSim.sim.world.width, h: antSim.sim.world.height }));
  check(Math.abs(fit.z - fit.f) < 0.01 && fit.r[2] - fit.r[0] >= fit.w, 'fit button shows the whole map');
  await shot(page, 'screenshot-whole-map');
  await page.evaluate(() => { const n = antSim.sim.world.nest; antSim.camera.flyTo(n.x, n.y, 2); });
  await sleep(1500);
  const c0 = await page.evaluate(() => ({ x: antSim.camera.x, y: antSim.camera.y }));
  await page.mouse.move(700, 450); await page.mouse.down(); await page.mouse.move(500, 350, { steps: 8 }); await page.mouse.up();
  const c1 = await page.evaluate(() => ({ x: antSim.camera.x, y: antSim.camera.y }));
  check(c1.x > c0.x + 50 && c1.y > c0.y + 20, `drag pans the map (${c0.x.toFixed(0)},${c0.y.toFixed(0)} -> ${c1.x.toFixed(0)},${c1.y.toFixed(0)})`);
  await page.keyboard.down('a'); await sleep(400); await page.keyboard.up('a');
  const c2 = await page.evaluate(() => antSim.camera.x);
  check(c2 < c1.x - 20, 'keyboard (A) pans left');

  console.log('tools');
  await page.evaluate(() => { const n = antSim.sim.world.nest; antSim.camera.flyTo(n.x, n.y, 2); });
  await sleep(1500);
  const f0 = await page.evaluate(() => antSim.sim.world.totalFood);
  await page.keyboard.press('f');
  await page.mouse.click(820, 300);
  const f1 = await page.evaluate(() => antSim.sim.world.totalFood);
  check(f1 > f0, `food tool drops food (${f0} -> ${f1})`);
  await page.keyboard.press('r');
  const wallsBefore = await page.evaluate(() => antSim.sim.world.wall.reduce((a, b) => a + b, 0));
  await page.mouse.move(560, 620); await page.mouse.down(); await page.mouse.move(660, 640, { steps: 6 }); await page.mouse.up();
  const wallsAfter = await page.evaluate(() => antSim.sim.world.wall.reduce((a, b) => a + b, 0));
  check(wallsAfter > wallsBefore, `rock tool paints obstacles (${wallsBefore} -> ${wallsAfter})`);
  await page.keyboard.press('e');
  await page.mouse.move(560, 620); await page.mouse.down(); await page.mouse.move(660, 640, { steps: 6 }); await page.mouse.up();
  const wallsErased = await page.evaluate(() => antSim.sim.world.wall.reduce((a, b) => a + b, 0));
  check(wallsErased < wallsAfter, 'eraser removes rock');
  await page.keyboard.press('v');

  console.log('ui');
  await page.keyboard.press('Space');
  const t0 = await page.evaluate(() => antSim.sim.tick); await sleep(500);
  const t1 = await page.evaluate(() => antSim.sim.tick);
  check(t0 === t1, 'space pauses');
  await page.keyboard.press('Space');
  await page.keyboard.press('p');
  check(await page.evaluate(() => antSim.renderer.pherMode === 1), 'P cycles pheromone view');
  await page.keyboard.press('p'); await page.keyboard.press('p'); await page.keyboard.press('p');
  await page.keyboard.press('h');
  check(await page.isVisible('#help'), 'help panel opens');
  await sleep(300);
  await shot(page, 'screenshot-help');
  await page.keyboard.press('Escape');
  check(!(await page.isVisible('#help')), 'help panel closes');
  const seedBefore = await page.evaluate(() => antSim.seedLabel);
  await page.keyboard.press('n'); await sleep(800);
  const seedAfter = await page.evaluate(() => antSim.getStats());
  check(seedAfter.seed !== seedBefore && seedAfter.tick < 100, 'N generates a new map');

  console.log('mobile viewport');
  const m = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const merr = []; m.on('pageerror', (e) => merr.push(String(e)));
  await m.goto(url + '?seed=meadow&autostart=1', { waitUntil: 'networkidle' });
  await m.waitForFunction(() => window.antSim && window.antSim.renderer.frame > 5, null, { timeout: 30000 });
  await m.evaluate(() => antSim.sim.run(2500)); await sleep(1500);
  await shot(m, 'screenshot-mobile');
  check(merr.length === 0, 'mobile boots without errors');

  check(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
} catch (err) {
  console.error(err); failures++;
} finally {
  await browser.close(); server.close();
}
console.log(`\n${failures ? 'FAILED' : 'PASSED'} (${failures} failure${failures === 1 ? '' : 's'}); screenshots: ${shots.join(', ')}`);
process.exit(failures ? 1 : 0);
