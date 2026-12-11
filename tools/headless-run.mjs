// Dev helper: run the sim headless and dump a PPM of walls/food/pheromones.
import { Simulation } from '../src/sim.js';
import { writeFileSync } from 'node:fs';
const seed = process.argv[2] || 'ants';
const ticks = +(process.argv[3] || 6000);
const sim = new Simulation({ seed });
const w = sim.world;
let wc = 0; for (const v of w.wall) wc += v;
console.log('seed', sim.seed, 'grid', w.gw, w.gh, 'wall%', (100 * wc / w.wall.length).toFixed(1), 'food', w.totalFood, 'clusters', w.clusters.length, 'nest', w.nest);
const t0 = performance.now();
for (let k = 1; k <= ticks; k++) {
  sim.step();
  if (k % 1000 === 0) console.log('tick', k, 'ants', sim.colony.count, 'delivered', sim.stats.delivered, 'food left', w.totalFood, 'ms/tick', ((performance.now() - t0) / k).toFixed(3));
}
const { gw, gh } = w; const buf = Buffer.alloc(gw * gh * 3);
for (let i = 0; i < gw * gh; i++) {
  let r = 40, g = 90, b = 40;
  if (w.wall[i]) { r = g = b = 110; }
  const f = Math.min(1, Math.sqrt(sim.field.food[i]) * 0.6), h = Math.min(1, Math.sqrt(sim.field.home[i]) * 0.6);
  r += f * 215; g += f * 120 + h * 60; b += h * 215;
  if (w.food[i]) { r = 255; g = 40; b = 60; }
  buf[i * 3] = Math.min(255, r); buf[i * 3 + 1] = Math.min(255, g); buf[i * 3 + 2] = Math.min(255, b);
}
for (let k = 0; k < sim.colony.count; k++) { const i = ((sim.colony.y[k] / 4) | 0) * gw + ((sim.colony.x[k] / 4) | 0); buf[i*3]=0;buf[i*3+1]=0;buf[i*3+2]=0; }
writeFileSync('/tmp/sim.ppm', Buffer.concat([Buffer.from(`P6 ${gw} ${gh} 255\n`), buf]));
