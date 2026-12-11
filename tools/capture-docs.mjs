// Captures the README screenshots + animated GIF into docs/ using headless Chrome.
//   node tools/capture-docs.mjs     (needs: npm install, python3 + Pillow for the GIF)
import { chromium } from 'playwright-core';
import { mkdir, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '../tests/e2e/server.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = join(ROOT, 'docs'), FRAMES = '/tmp/ant-gif-frames';
const CHROME = process.env.CHROME || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await mkdir(DOCS, { recursive: true }); await rm(FRAMES, { recursive: true, force: true }); await mkdir(FRAMES);

const { server, url } = await serve(ROOT);
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(url + '?seed=meadow&autostart=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.antSim && antSim.renderer.frame > 3);
await page.evaluate(() => antSim.sim.run(6500));
const fly = async (x, y, z, wait = 1800) => { await page.evaluate(([x, y, z]) => { antSim.camera.flyTo(x, y, z); }, [x, y, z]); await sleep(wait); };
const nest = await page.evaluate(() => antSim.sim.world.nest);
// strongest food-trail cell 160-320 px from the nest = a good close-up spot
const trail = await page.evaluate(() => {
  const s = antSim.sim, w = s.world, f = s.field.food; let best = 0, bi = 0;
  for (let i = 0; i < f.length; i++) { const x = (i % w.gw) * 4, y = ((i / w.gw) | 0) * 4, d = Math.hypot(x - w.nest.x, y - w.nest.y); if (d > 160 && d < 320 && f[i] > best) { best = f[i]; bi = i; } }
  return { x: (bi % w.gw) * 4, y: ((bi / w.gw) | 0) * 4 };
});
await fly(nest.x, nest.y, 2); await page.screenshot({ path: join(DOCS, 'screenshot-nest.png') });
await fly(trail.x, trail.y, 4); await page.screenshot({ path: join(DOCS, 'screenshot-closeup.png') });
await page.evaluate(() => antSim.camera.fit()); await sleep(1800);
await page.screenshot({ path: join(DOCS, 'screenshot-whole-map.png') });
await fly(nest.x, nest.y, 1.5);
await page.keyboard.press('p'); await page.keyboard.press('p'); await page.keyboard.press('p'); await sleep(600); // pheromones off
await page.screenshot({ path: join(DOCS, 'screenshot-no-overlay.png') });
await page.keyboard.press('p'); // back to both

// GIF: crop around the nest at zoom 3, ~30 fps worth of frames
await fly(nest.x + (trail.x - nest.x) * 0.3, nest.y + (trail.y - nest.y) * 0.3, 3, 2000);
await page.evaluate(() => { document.getElementById('hud').style.display = 'none'; });
await page.evaluate(() => { antSim.paused = true; });
for (let i = 0; i < 90; i++) {
  await page.evaluate(() => { for (let k = 0; k < 2; k++) antSim.sim.step(); });
  await sleep(40);
  await page.screenshot({ path: join(FRAMES, String(i).padStart(3, '0') + '.png'), clip: { x: 320, y: 150, width: 800, height: 600 } });
}
await page.evaluate(() => { document.getElementById('hud').style.display = ''; antSim.paused = false; });

// performance probe: a big colony at 1x
const perf = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await perf.goto(url + '?seed=meadow&autostart=1&ants=1200', { waitUntil: 'networkidle' });
await perf.waitForFunction(() => window.antSim && antSim.renderer.frame > 3);
await perf.evaluate(() => antSim.sim.run(1500));
await perf.evaluate(() => antSim.camera.flyTo(antSim.sim.world.nest.x, antSim.sim.world.nest.y, 2));
await sleep(4000);
console.log('perf (1200 ants, zoom 2):', await perf.evaluate(() => ({ ants: antSim.sim.colony.count, fps: Math.round(antSim.fps) })));
await perf.evaluate(() => antSim.camera.fit()); await sleep(3000);
console.log('perf (1200 ants, whole map):', await perf.evaluate(() => ({ ants: antSim.sim.colony.count, fps: Math.round(antSim.fps) })));
await browser.close(); server.close();

execFileSync('python3', ['-c', `
from PIL import Image
import glob
fs = sorted(glob.glob('${FRAMES}/*.png'))
ims = [Image.open(f).convert('RGB').resize((560, 420), Image.NEAREST) for f in fs]
pal = ims[len(ims)//2].quantize(colors=128, method=Image.Quantize.MEDIANCUT)
q = [im.quantize(palette=pal, dither=Image.Dither.NONE) for im in ims]
q[0].save('${join(DOCS, 'demo.gif')}', save_all=True, append_images=q[1:], duration=50, loop=0, optimize=True)
print('gif frames', len(q))
`], { stdio: 'inherit' });
console.log('docs written to', DOCS);
