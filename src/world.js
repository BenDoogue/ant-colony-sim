// The world: a seeded, procedurally generated map stored as flat typed-array
// grids (one cell = CELL x CELL world pixels). Holds obstacles (rocks), food
// and the nest. Pure logic - rendering lives in terrain.js / renderer.js.
import { CELL, WORLD_W, WORLD_H, FOOD } from './config.js';
import { mulberry32, ValueNoise } from './rng.js';

export const FOOD_TYPES = ['berry', 'blue', 'seed', 'crumb'];

export class World {
  constructor({ width = WORLD_W, height = WORLD_H, seed = 1 } = {}) {
    this.width = width;
    this.height = height;
    this.seed = seed >>> 0;
    this.gw = Math.ceil(width / CELL);
    this.gh = Math.ceil(height / CELL);
    const n = this.gw * this.gh;
    this.wall = new Uint8Array(n);
    this.food = new Uint8Array(n);
    this.foodType = new Uint8Array(n);
    this.reachable = new Uint8Array(n);
    this.nest = { x: width / 2, y: height / 2, r: 15 };
    this.totalFood = 0;
    this.initialFood = 0;
    this.clusters = [];       // {x, y, r, type} for UI / minimap
    this.foodDirty = [];      // cell indices whose food changed (renderer consumes)
    this.wallDirty = [];      // [x0, y0, x1, y1] world-px rects whose walls changed
    this.rng = mulberry32(this.seed ^ 0x9e3779b9);
  }

  // ------------------------------------------------------------------ queries
  cellIndex(x, y) {
    const cx = x >> 2, cy = y >> 2; // CELL === 4
    if (x < 0 || y < 0 || cx >= this.gw || cy >= this.gh) return -1;
    return cy * this.gw + cx;
  }
  isWall(x, y) {
    const i = this.cellIndex(x, y);
    return i < 0 || this.wall[i] === 1;
  }
  distToNest(x, y) { return Math.hypot(x - this.nest.x, y - this.nest.y); }

  // --------------------------------------------------------------- generation
  generate() {
    const { gw, gh, rng } = this;
    const n1 = new ValueNoise(this.seed + 11), n2 = new ValueNoise(this.seed + 23);
    this.nest.x = Math.round(this.width * (0.38 + 0.24 * rng()));
    this.nest.y = Math.round(this.height * (0.38 + 0.24 * rng()));

    // Rock field: fbm blobs + ridged noise, with the nest surroundings cleared.
    const val = new Float32Array(gw * gh);
    for (let cy = 0; cy < gh; cy++) {
      for (let cx = 0; cx < gw; cx++) {
        const wx = (cx + 0.5) * CELL, wy = (cy + 0.5) * CELL;
        const blob = n1.fbm(wx / 230, wy / 230, 4);
        const ridge = 1 - Math.abs(n2.fbm(wx / 160, wy / 160, 3) * 2 - 1);
        const d = Math.hypot(wx - this.nest.x, wy - this.nest.y);
        val[cy * gw + cx] = blob * 0.62 + ridge * 0.38 - Math.max(0, 1 - d / 190) * 0.6;
      }
    }
    // Pick the threshold so roughly 13% of the map is rock, whatever the seed.
    const sorted = Float32Array.from(val).sort();
    const thresh = sorted[Math.floor(sorted.length * 0.87)];
    for (let i = 0; i < val.length; i++) this.wall[i] = val[i] > thresh ? 1 : 0;

    // A scattering of lone boulders for texture.
    for (let k = 0; k < 46; k++) {
      const bx = rng() * this.width, by = rng() * this.height;
      if (this.distToNest(bx, by) < 160) continue;
      this._disc(bx, by, 6 + rng() * 11, (i) => { this.wall[i] = 1; }, 0.35);
    }
    this._sealBorder();
    this._computeReachable(true);

    // Food clusters: a couple close to home so trails form quickly, the rest far.
    this.food.fill(0); this.totalFood = 0; this.clusters = [];
    for (let k = 0; k < FOOD.initialClusters; k++) {
      const near = k < 2;
      this.spawnFoodCluster(near ? 170 : 330, near ? 330 : 1100);
    }
    this.initialFood = this.totalFood;
    this.wallDirty.push([0, 0, this.width, this.height]);
    return this;
  }

  _sealBorder() {
    const { gw, gh } = this;
    for (let x = 0; x < gw; x++) { this.wall[x] = 1; this.wall[(gh - 1) * gw + x] = 1; }
    for (let y = 0; y < gh; y++) { this.wall[y * gw] = 1; this.wall[y * gw + gw - 1] = 1; }
  }

  /** Flood fill from the nest. If `sealPockets`, unreachable open cells become rock. */
  _computeReachable(sealPockets = false) {
    const { gw, gh } = this;
    const reach = this.reachable; reach.fill(0);
    const start = this.cellIndex(this.nest.x, this.nest.y);
    const stack = new Int32Array(gw * gh); let sp = 0;
    this.wall[start] = 0; reach[start] = 1; stack[sp++] = start;
    while (sp > 0) {
      const i = stack[--sp];
      const x = i % gw;
      const nb = [x > 0 ? i - 1 : -1, x < gw - 1 ? i + 1 : -1, i - gw, i + gw];
      for (const j of nb) {
        if (j >= 0 && j < gw * gh && !reach[j] && !this.wall[j]) { reach[j] = 1; stack[sp++] = j; }
      }
    }
    if (sealPockets) for (let i = 0; i < reach.length; i++) if (!reach[i]) this.wall[i] = 1;
  }

  /** Visit every cell whose centre lies within r px of (x, y); optional noisy edge. */
  _disc(x, y, r, fn, wobble = 0) {
    const { gw, gh, rng } = this;
    const c0x = Math.max(0, Math.floor((x - r * (1 + wobble)) / CELL)), c1x = Math.min(gw - 1, Math.ceil((x + r * (1 + wobble)) / CELL));
    const c0y = Math.max(0, Math.floor((y - r * (1 + wobble)) / CELL)), c1y = Math.min(gh - 1, Math.ceil((y + r * (1 + wobble)) / CELL));
    const phase = rng ? rng() * 6.28 : 0;
    for (let cy = c0y; cy <= c1y; cy++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        const dx = (cx + 0.5) * CELL - x, dy = (cy + 0.5) * CELL - y;
        const a = Math.atan2(dy, dx);
        const rr = r * (1 + wobble * 0.5 * (Math.sin(a * 3 + phase) * 0.6 + Math.sin(a * 5 + phase * 2) * 0.4));
        const d = Math.hypot(dx, dy);
        if (d <= rr) fn(cy * gw + cx, d / rr);
      }
    }
  }

  // --------------------------------------------------------------------- food
  /** Place a food cluster at a random reachable spot between minD and maxD px from the nest. */
  spawnFoodCluster(minD = 300, maxD = 1100) {
    const { rng } = this;
    for (let attempt = 0; attempt < 400; attempt++) {
      const a = rng() * Math.PI * 2, d = minD + rng() * (maxD - minD);
      const x = this.nest.x + Math.cos(a) * d, y = this.nest.y + Math.sin(a) * d;
      if (x < 60 || y < 60 || x > this.width - 60 || y > this.height - 60) continue;
      const i = this.cellIndex(x, y);
      if (i < 0 || !this.reachable[i]) continue;
      if (this.clusters.some((c) => Math.hypot(c.x - x, c.y - y) < 190)) continue;
      const r = 18 + rng() * 16;
      const type = Math.floor(rng() * FOOD_TYPES.length);
      let placed = 0;
      this._disc(x, y, r, (ci, t) => {
        if (this.wall[ci] || !this.reachable[ci]) return;
        const amt = Math.max(1, Math.min(FOOD.maxPerCell, Math.round(2 + 7 * (1 - t) + rng() * 2)));
        this._setFood(ci, amt, type); placed++;
      }, 0.3);
      if (placed < 8) continue;
      this.clusters.push({ x, y, r, type });
      return { x, y, r, type };
    }
    return null;
  }

  _setFood(i, amount, type) {
    this.totalFood += amount - this.food[i];
    this.food[i] = amount;
    if (amount > 0) this.foodType[i] = type;
    this.foodDirty.push(i);
  }

  /** Take one unit of food from cell i. Returns carry code (type + 1) or 0. */
  takeFood(i) {
    if (i < 0 || this.food[i] === 0) return 0;
    this.food[i]--; this.totalFood--;
    this.foodDirty.push(i);
    return this.foodType[i] + 1;
  }

  // ------------------------------------------------------------------ editing
  paintFood(x, y, r, type = 0) {
    this._disc(x, y, r, (i, t) => {
      if (this.wall[i]) return;
      const add = Math.round(3 + 4 * (1 - t));
      this._setFood(i, Math.min(FOOD.maxPerCell, this.food[i] + add), type);
    });
    this.initialFood = Math.max(this.initialFood, this.totalFood);
  }

  paintWall(x, y, r) {
    let changed = false;
    this._disc(x, y, r, (i) => {
      const cx = (i % this.gw + 0.5) * CELL, cy = (Math.floor(i / this.gw) + 0.5) * CELL;
      if (this.distToNest(cx, cy) < this.nest.r + 14 || this.wall[i]) return;
      if (this.food[i]) this._setFood(i, 0, 0);
      this.wall[i] = 1; changed = true;
    });
    if (changed) this.wallDirty.push([x - r - 8, y - r - 8, x + r + 8, y + r + 8]);
    return changed;
  }

  erase(x, y, r) {
    let changed = false;
    const { gw, gh } = this;
    this._disc(x, y, r, (i) => {
      const cx = i % gw, cy = Math.floor(i / gw);
      if (this.food[i]) this._setFood(i, 0, 0);
      if (this.wall[i] && cx > 0 && cy > 0 && cx < gw - 1 && cy < gh - 1) { this.wall[i] = 0; changed = true; }
    });
    if (changed) { this.wallDirty.push([x - r - 8, y - r - 8, x + r + 8, y + r + 8]); }
    return changed;
  }

  /** Forget clusters that have been eaten (so new ones can appear nearby). */
  pruneClusters() {
    this.clusters = this.clusters.filter((c) => {
      let left = 0;
      this._disc(c.x, c.y, c.r * 1.4, (i) => { left += this.food[i]; });
      return left > 0;
    });
  }

  /** Recompute reachability (after edits) - used before spawning new food. */
  refreshReachability() { this._computeReachable(false); }
}
