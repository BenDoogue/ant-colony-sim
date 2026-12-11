// Procedural pixel-art terrain. Produces raw RGBA buffers (no DOM), so it can
// run anywhere; renderer.js uploads them to canvases.
//
//  buildGround()  grass / dirt with ordered (Bayer) dithering + stamped decorations
//  TerrainComposer.composeRegion()  draws dome-shaded rocks with moss, rim light,
//                  outlines and soft cast shadows on top of the ground.
import { CELL } from './config.js';
import { ValueNoise, hash2, mulberry32 } from './rng.js';

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

export const PALETTE = {
  lush: ['#2c5228', '#386a2f', '#4a8236', '#5f9a3e', '#82b84f'].map(hex),
  dry: ['#4a6229', '#5f7a30', '#77923a', '#93aa4a', '#b5c468'].map(hex),
  dirt: ['#5a3a25', '#74502f', '#8e673d', '#a88050', '#c29b68'].map(hex),
  rock: ['#3a3436', '#554c4b', '#736862', '#93877c', '#b5aa9b', '#d8cfbf'].map(hex),
  moss: ['#3d5c2c', '#557a35', '#6f9640'].map(hex),
  shadow: [24, 34, 30],
};

/** Bilinear sample of a cell-resolution float grid at world pixel (x, y). */
function sampleGrid(grid, gw, gh, x, y) {
  let fx = x / CELL - 0.5, fy = y / CELL - 0.5;
  if (fx < 0) fx = 0; if (fy < 0) fy = 0;
  if (fx > gw - 1.001) fx = gw - 1.001; if (fy > gh - 1.001) fy = gh - 1.001;
  const ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy;
  const i = iy * gw + ix;
  const a = grid[i], b = grid[i + 1], c = grid[i + gw], d = grid[i + gw + 1];
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
}

function cellField(world, fn) {
  const { gw, gh } = world;
  const f = new Float32Array(gw * gh);
  for (let cy = 0; cy < gh; cy++) for (let cx = 0; cx < gw; cx++) f[cy * gw + cx] = fn((cx + 0.5) * CELL, (cy + 0.5) * CELL);
  return f;
}

/**
 * Ground: two grass palettes (lush / dry) and dirt patches, dithered together.
 * `atlas` = { rects: {name: [x,y,w,h]}, data: Uint8ClampedArray, width } for decorations.
 */
export function buildGround(world, atlas) {
  const { width: W, height: H, gw, gh, nest } = world;
  const seed = world.seed;
  const nL = new ValueNoise(seed + 101), nM = new ValueNoise(seed + 202), nD = new ValueNoise(seed + 303), nN = new ValueNoise(seed + 404);
  const L = cellField(world, (x, y) => nL.fbm(x / 340, y / 340, 3));
  const M = cellField(world, (x, y) => nM.fbm(x / 210, y / 210, 3));
  const D = cellField(world, (x, y) => nD.fbm(x / 46, y / 46, 2));
  const NW = cellField(world, (x, y) => nN.fbm(x / 30, y / 30, 2));
  const out = new Uint8ClampedArray(W * H * 4);
  const { lush, dry, dirt } = PALETTE;
  const dirtMask = new Uint8Array(W * H);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const b = BAYER[((y & 3) << 2) | (x & 3)];
      const l = sampleGrid(L, gw, gh, x, y), m = sampleGrid(M, gw, gh, x, y);
      const d = sampleGrid(D, gw, gh, x, y), wob = sampleGrid(NW, gw, gh, x, y);
      const h = hash2(x, y, seed);
      const nd = Math.hypot(x - nest.x, y - nest.y);
      const dirtiness = Math.max((0.37 - l) * 5.5, (1 - nd / (92 + wob * 56)) * 2.4) + (d - 0.5) * 0.5;
      let col;
      const o = (y * W + x) * 4;
      if (dirtiness + (b - 0.5) * 0.45 > 0.5) {
        dirtMask[y * W + x] = 1;
        let t = 0.25 + (d - 0.5) * 1.4 + (b - 0.5) * 0.5 + (h - 0.5) * 0.25;
        let k = Math.max(0, Math.min(4, Math.floor(t * 4 + 1)));
        if (h < 0.025) k = Math.min(4, k + 2); else if (h > 0.985) k = 0;
        col = dirt[k];
      } else {
        const pal = m + (b - 0.5) * 0.12 > 0.56 ? dry : lush;
        let t = 0.42 + (d - 0.5) * 1.3 + (b - 0.5) * 0.3 + (h - 0.5) * 0.14;
        let k = Math.max(0, Math.min(3, Math.floor(t * 3.2)));
        if (h < 0.016) k = 4; else if (h > 0.985) k = 0;     // blade glints & shade flecks
        col = pal[k];
      }
      out[o] = col[0]; out[o + 1] = col[1]; out[o + 2] = col[2]; out[o + 3] = 255;
    }
  }
  if (atlas) decorate(world, out, atlas, dirtMask);
  return out;
}

function stamp(out, W, H, atlas, name, x, y) {
  const r = atlas.rects[name];
  if (!r) return;
  const [sx, sy, sw, sh] = r;
  x = Math.round(x - sw / 2); y = Math.round(y - sh / 2);
  for (let j = 0; j < sh; j++) {
    const py = y + j; if (py < 0 || py >= H) continue;
    for (let i = 0; i < sw; i++) {
      const px = x + i; if (px < 0 || px >= W) continue;
      const s = ((sy + j) * atlas.width + sx + i) * 4;
      const a = atlas.data[s + 3] / 255;
      if (a === 0) continue;
      const o = (py * W + px) * 4;
      out[o] = out[o] * (1 - a) + atlas.data[s] * a;
      out[o + 1] = out[o + 1] * (1 - a) + atlas.data[s + 1] * a;
      out[o + 2] = out[o + 2] * (1 - a) + atlas.data[s + 2] * a;
    }
  }
}

function decorate(world, out, atlas, dirtMask) {
  const { width: W, height: H, nest } = world;
  const rng = mulberry32(world.seed ^ 0xdec0de);
  const ok = (x, y, clear = 2) => {
    if (world.distToNest(x, y) < 70) return false;
    for (let dy = -clear; dy <= clear; dy++) for (let dx = -clear; dx <= clear; dx++) {
      const i = world.cellIndex(x + dx * CELL, y + dy * CELL);
      if (i < 0 || world.wall[i] || world.food[i]) return false;
    }
    return true;
  };
  const nearRock = (x, y) => {
    for (const [dx, dy] of [[12, 0], [-12, 0], [0, 12], [0, -12]]) if (world.isWall(x + dx, y + dy)) return true;
    return false;
  };
  const place = (count, names, pred = () => true, clear = 2) => {
    for (let k = 0, tries = 0; k < count && tries < count * 20; tries++) {
      const x = rng() * W, y = rng() * H;
      if (!ok(x, y, clear) || !pred(x, y)) continue;
      stamp(out, W, H, atlas, names[Math.floor(rng() * names.length)], x, y); k++;
    }
  };
  const area = (W * H) / (2048 * 1344);
  const onGrass = (x, y) => !dirtMask[(y | 0) * W + (x | 0)];
  const onDirt = (x, y) => !!dirtMask[(y | 0) * W + (x | 0)];
  place(1100 * area, ['tuft_0', 'tuft_1', 'tuft_2', 'tuft_3'], onGrass, 1);
  place(140 * area, ['clover_0'], onGrass, 1);
  place(220 * area, ['pebble_0', 'pebble_1', 'pebble_4'], onDirt, 1);
  place(120 * area, ['pebble_0', 'pebble_1', 'pebble_2', 'pebble_3', 'pebble_5'], () => true, 1);
  place(70 * area, ['leaf_0', 'leaf_1', 'leaf_2', 'leaf_3', 'leaf_4', 'leaf_5'], () => true, 2);
  place(34 * area, ['twig_0', 'twig_1'], () => true, 2);
  place(26 * area, ['mushroom_0'], nearRock, 1);
  // flower meadows: clusters of one colour
  for (let c = 0; c < 34 * area; c++) {
    const cx = rng() * W, cy = rng() * H;
    if (!onGrass(cx, cy)) continue;
    const name = `flower_${Math.floor(rng() * 6)}`;
    const n = 4 + Math.floor(rng() * 10);
    for (let k = 0; k < n; k++) {
      const a = rng() * 6.283, r = Math.sqrt(rng()) * 34;
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (x > 4 && y > 4 && x < W - 4 && y < H - 4 && ok(x, y, 1) && onGrass(x, y)) stamp(out, W, H, atlas, name, x, y);
    }
  }
  // a ring of trampled grains around the nest
  for (let k = 0; k < 160; k++) {
    const a = rng() * 6.283, r = 30 + rng() * 40;
    const x = Math.round(nest.x + Math.cos(a) * r), y = Math.round(nest.y + Math.sin(a) * r);
    if (x < 0 || y < 0 || x >= W || y >= H || world.isWall(x, y)) continue;
    const o = (y * W + x) * 4, c = PALETTE.dirt[rng() < 0.5 ? 4 : 3];
    out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2];
  }
}

/** Renders rocks + shadows over the ground; supports partial redraws after edits. */
export class TerrainComposer {
  constructor(world, base) {
    this.world = world;
    this.base = base;
    this.noise = new ValueNoise(world.seed + 505);
    this.moss = new ValueNoise(world.seed + 606);
    this.smooth = new Float32Array(world.gw * world.gh);
    this.wallF = new Float32Array(world.gw * world.gh);
    this.blur1 = new Float32Array(world.gw * world.gh);
    this.refreshFields(0, 0, world.gw - 1, world.gh - 1);
  }

  /** Recompute the float wall field and its blurred "height" in a cell range. */
  refreshFields(c0x, c0y, c1x, c1y) {
    const { gw, gh, wall } = this.world;
    const x0 = Math.max(0, c0x - 4), y0 = Math.max(0, c0y - 4), x1 = Math.min(gw - 1, c1x + 4), y1 = Math.min(gh - 1, c1y + 4);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.wallF[y * gw + x] = wall[y * gw + x];
    // two passes of a 3x3 box blur give a soft dome "height" for shading
    const box = (src, dst) => {
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        let sum = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          sum += xx < 0 || yy < 0 || xx >= gw || yy >= gh ? 1 : src[yy * gw + xx];
        }
        dst[y * gw + x] = sum / 9;
      }
    };
    box(this.wallF, this.blur1);
    box(this.blur1, this.smooth);
  }

  rockAt(x, y) {
    const { gw, gh } = this.world;
    if (x < 0 || y < 0 || x >= this.world.width || y >= this.world.height) return true;
    const v = sampleGrid(this.wallF, gw, gh, x, y) + (this.noise.at(x / 4.5, y / 4.5) - 0.5) * 0.55;
    return v > 0.5;
  }

  /** Write final pixels for world-pixel rect into `out` (RGBA, world-sized). */
  composeRegion(out, x0, y0, x1, y1) {
    const { width: W, height: H, gw, gh } = this.world;
    x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
    x1 = Math.min(W, Math.ceil(x1)); y1 = Math.min(H, Math.ceil(y1));
    if (x1 <= x0 || y1 <= y0) return null;
    // rock mask with a margin for outlines / shadows
    const m = 5, mw = x1 - x0 + 2 * m, mh = y1 - y0 + 2 * m;
    const mask = new Uint8Array(mw * mh);
    for (let j = 0; j < mh; j++) for (let i = 0; i < mw; i++) mask[j * mw + i] = this.rockAt(x0 - m + i, y0 - m + j) ? 1 : 0;
    const R = (x, y) => mask[(y - y0 + m) * mw + (x - x0 + m)];
    const { rock, moss, shadow } = PALETTE;
    const base = this.base, sm = this.smooth;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const o = (y * W + x) * 4;
        const b = BAYER[((y & 3) << 2) | (x & 3)];
        if (R(x, y)) {
          const gx = sampleGrid(sm, gw, gh, x + 3, y) - sampleGrid(sm, gw, gh, x - 3, y);
          const gy = sampleGrid(sm, gw, gh, x, y + 3) - sampleGrid(sm, gw, gh, x, y - 3);
          const n = this.noise.at(x / 3, y / 3);
          let l = 0.5 + (gx * 0.55 + gy * 0.65) * 1.6 + (n - 0.5) * 0.35 + (b - 0.5) * 0.28;
          let k = Math.max(0, Math.min(4, Math.floor(l * 5)));
          let col = rock[k];
          const mv = this.moss.fbm(x / 14, y / 14, 2);
          if (mv > 0.6 && l > 0.45 && b < (mv - 0.6) * 6) col = moss[Math.min(2, Math.max(0, k - 2))];
          if (!R(x - 1, y - 1) || !R(x, y - 1)) col = rock[Math.min(5, k + 2)];       // rim light
          if (!R(x + 1, y) || !R(x, y + 1) || !R(x + 1, y + 1)) col = rock[0];        // outline
          if (hash2(x, y, 77) < 0.03) col = rock[Math.max(0, k - 1)];                 // grit
          out[o] = col[0]; out[o + 1] = col[1]; out[o + 2] = col[2]; out[o + 3] = 255;
        } else {
          let r = base[o], g = base[o + 1], bl = base[o + 2];
          // soft cast shadow towards the bottom-right, plus ambient occlusion
          let s = 0;
          if (R(x - 1, y - 2)) s += 0.42; else if (R(x - 2, y - 3)) s += 0.36; else if (R(x - 3, y - 5)) s += 0.22 * (b < 0.5 ? 1 : 0.4);
          const ao = sampleGrid(sm, gw, gh, x, y) * 0.35;
          const f = Math.min(0.55, s + ao);
          r = r * (1 - f) + shadow[0] * f; g = g * (1 - f) + shadow[1] * f; bl = bl * (1 - f) + shadow[2] * f;
          out[o] = r; out[o + 1] = g; out[o + 2] = bl; out[o + 3] = 255;
        }
      }
    }
    return [x0, y0, x1, y1];
  }
}
