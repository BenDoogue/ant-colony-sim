// Canvas renderer: cached terrain/food layers, pheromone glow, sprite ants,
// particles, drifting cloud shadows and a vignette. All drawing is in world
// pixels under a camera transform with image smoothing off (crisp pixels).
import { CELL, PHEROMONE } from './config.js';
import { buildGround, TerrainComposer } from './terrain.js';
import { FOOD_TYPES } from './world.js';
import { ValueNoise, hash2 } from './rng.js';

const ANT_SIZE = 15, ANT_DIRS = 32, ANT_FRAMES = 3;
const WALK = [0, 1, 2, 1];
const CARRY_DOT = ['#f2d6a2', '#f27a7a', '#8fa6ee', '#f2d77e', '#efc78e'];

export const PHER_MODES = ['both', 'food', 'home', 'off'];

export class Renderer {
  constructor(canvas, assets) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.assets = assets; // { ants, sprites, spriteRects, atlasData }
    this.dpr = 1;
    this.pherMode = 0;
    this.particles = [];
    this.time = 0;
    this.frame = 0;
    this.cloud = this._makeClouds();
  }

  /** (Re)build cached layers for a new world. */
  setWorld(world) {
    this.world = world;
    const { width: W, height: H } = world;
    const atlas = { rects: this.assets.spriteRects, data: this.assets.atlasData, width: this.assets.sprites.width };
    const base = buildGround(world, atlas);
    this.composer = new TerrainComposer(world, base);
    this.groundPixels = new ImageData(W, H);
    this.composer.composeRegion(this.groundPixels.data, 0, 0, W, H);
    this.ground = this._canvas(W, H);
    this.ground.getContext('2d').putImageData(this.groundPixels, 0, 0);
    world.wallDirty.length = 0;

    this.foodLayer = this._canvas(W, H);
    this.foodCtx = this.foodLayer.getContext('2d');
    this._redrawAllFood();

    this.pher = this._canvas(world.gw, world.gh);
    this.pherCtx = this.pher.getContext('2d');
    this.pherImg = this.pherCtx.createImageData(world.gw, world.gh);
    this.particles.length = 0;
  }

  _canvas(w, h) {
    const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
    return c;
  }

  resize(cssW, cssH, dpr) {
    this.dpr = dpr;
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    this.canvas.style.width = cssW + 'px';
    this.canvas.style.height = cssH + 'px';
  }

  // ------------------------------------------------------------ layer updates
  _drawFoodCell(ctx, i) {
    const w = this.world, amt = w.food[i];
    if (!amt) return;
    const cx = i % w.gw, cy = (i / w.gw) | 0;
    const lvl = amt >= 6 ? 2 : amt >= 3 ? 1 : 0;
    const v = (hash2(cx, cy, 9) * 3) | 0;
    const r = this.assets.spriteRects[`food_${FOOD_TYPES[w.foodType[i]]}_${lvl}_${v}`];
    if (!r) return;
    const jx = ((hash2(cx, cy, 3) * 3) | 0) - 1, jy = ((hash2(cx, cy, 4) * 3) | 0) - 1;
    const x = cx * CELL + 2 - (r[2] >> 1) + jx, y = cy * CELL + 2 - (r[3] >> 1) + jy;
    ctx.drawImage(this.assets.sprites, r[0], r[1], r[2], r[3], x, y, r[2], r[3]);
  }

  _redrawAllFood() {
    const ctx = this.foodCtx, w = this.world;
    ctx.clearRect(0, 0, w.width, w.height);
    for (let i = 0; i < w.food.length; i++) if (w.food[i]) this._drawFoodCell(ctx, i);
    w.foodDirty.length = 0;
  }

  _updateFood() {
    const w = this.world, ctx = this.foodCtx;
    if (!w.foodDirty.length) return;
    if (w.foodDirty.length > 4000) { this._redrawAllFood(); return; }
    const seen = new Set(w.foodDirty);
    w.foodDirty.length = 0;
    for (const i of seen) {
      const cx = i % w.gw, cy = (i / w.gw) | 0;
      // clear the cell (plus sprite overhang) and repaint its neighbourhood clipped to it
      ctx.save();
      ctx.beginPath(); ctx.rect(cx * CELL - 2, cy * CELL - 2, CELL + 4, CELL + 4); ctx.clip();
      ctx.clearRect(cx * CELL - 2, cy * CELL - 2, CELL + 4, CELL + 4);
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const x = cx + dx, y = cy + dy;
        if (x >= 0 && y >= 0 && x < w.gw && y < w.gh) this._drawFoodCell(ctx, y * w.gw + x);
      }
      ctx.restore();
    }
  }

  _updateWalls() {
    const w = this.world;
    if (!w.wallDirty.length) return;
    const gctx = this.ground.getContext('2d');
    for (const [x0, y0, x1, y1] of w.wallDirty) {
      this.composer.refreshFields(Math.floor(x0 / CELL), Math.floor(y0 / CELL), Math.ceil(x1 / CELL), Math.ceil(y1 / CELL));
      const r = this.composer.composeRegion(this.groundPixels.data, x0 - 12, y0 - 12, x1 + 12, y1 + 12);
      if (r) gctx.putImageData(this.groundPixels, 0, 0, r[0], r[1], r[2] - r[0], r[3] - r[1]);
    }
    w.wallDirty.length = 0;
  }

  _updatePheromones(field) {
    const d = this.pherImg.data, home = field.home, food = field.food;
    const mode = PHER_MODES[this.pherMode];
    const showF = mode === 'both' || mode === 'food', showH = mode === 'both' || mode === 'home';
    const inv = 1 / PHEROMONE.max;
    for (let i = 0, o = 0; i < home.length; i++, o += 4) {
      const f = showF ? Math.sqrt(food[i] * inv) : 0;
      const h = showH ? Math.sqrt(home[i] * inv) * 0.7 : 0;
      const s = f + h;
      if (s < 0.02) { d[o + 3] = 0; continue; }
      // warm gold for the food trail, cool cyan for the home trail; the
      // stronger one dominates the colour so overlaps don't wash out to grey
      const wf = f * f * f, wh = h * h * h, ws = wf + wh + 1e-6;
      d[o] = (255 * wf + 90 * wh) / ws;
      d[o + 1] = (196 * wf + 190 * wh) / ws;
      d[o + 2] = (70 * wf + 255 * wh) / ws;
      d[o + 3] = Math.min(220, s * 340);
    }
    this.pherCtx.putImageData(this.pherImg, 0, 0);
  }

  _makeClouds() {
    const S = 128, c = this._canvas(S, S), g = c.getContext('2d');
    const img = g.createImageData(S, S), n = new ValueNoise(4242);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      // tileable: blend four offset samples
      const fx = x / S, fy = y / S;
      const s = (u, v) => n.fbm(u * 4, v * 4, 3);
      const v = s(fx, fy) * (1 - fx) * (1 - fy) + s(fx + 1, fy) * fx * (1 - fy) + s(fx, fy + 1) * (1 - fx) * fy + s(fx + 1, fy + 1) * fx * fy;
      const a = Math.max(0, Math.min(1, (v - 0.5) * 4));
      const o = (y * S + x) * 4;
      img.data[o] = 20; img.data[o + 1] = 30; img.data[o + 2] = 40; img.data[o + 3] = a * 255;
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  // ------------------------------------------------------------------- events
  _consumeEvents(sim) {
    for (const e of sim.events) {
      if (this.particles.length > 400) break;
      if (e.type === 'deliver') {
        for (let k = 0; k < 3; k++) this.particles.push({ x: e.x + (Math.random() - 0.5) * 10, y: e.y - 2, vx: (Math.random() - 0.5) * 0.4, vy: -0.35 - Math.random() * 0.3, life: 1, col: CARRY_DOT[e.data] || '#fff', kind: 'spark' });
      } else if (e.type === 'pickup') {
        this.particles.push({ x: e.x, y: e.y, vx: (Math.random() - 0.5) * 0.6, vy: (Math.random() - 0.5) * 0.6, life: 0.7, col: CARRY_DOT[e.data] || '#fff', kind: 'crumb' });
      }
    }
    sim.events.length = 0;
  }

  // --------------------------------------------------------------------- draw
  draw(sim, camera, dt, opts = {}) {
    const ctx = this.ctx, w = this.world, dpr = this.dpr;
    this.time += dt; this.frame++;
    this._updateWalls();
    this._updateFood();
    if (this.pherMode !== 3 && (this.frame % 2 === 0 || opts.forcePher)) this._updatePheromones(sim.field);
    this._consumeEvents(sim);

    const z = camera.zoom * dpr;
    const ox = Math.round(this.canvas.width / 2 - camera.x * z), oy = Math.round(this.canvas.height / 2 - camera.y * z);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#17121a';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(z, 0, 0, z, ox, oy);
    ctx.imageSmoothingEnabled = false;

    // ground + rocks
    ctx.drawImage(this.ground, 0, 0);

    // pheromone glow (smoothed on purpose: soft light over crisp pixels)
    if (this.pherMode !== 3) {
      ctx.imageSmoothingEnabled = true;
      ctx.globalAlpha = camera.zoom < 1 ? 0.95 : 0.75;
      ctx.drawImage(this.pher, 0, 0, w.gw * CELL, w.gh * CELL);
      ctx.globalAlpha = 1;
      ctx.imageSmoothingEnabled = false;
    }

    ctx.drawImage(this.foodLayer, 0, 0);

    // nest
    const nr = this.assets.spriteRects.nest;
    ctx.drawImage(this.assets.sprites, nr[0], nr[1], nr[2], nr[3], Math.round(w.nest.x - nr[2] / 2 + 1), Math.round(w.nest.y - nr[3] / 2 + 1), nr[2], nr[3]);

    this._drawAnts(sim.colony, camera, ctx, z);
    this._drawParticles(ctx, dt);

    // drifting cloud shadows, screen-tiled in world space
    const cs = 1400, cdx = (this.time * 6) % cs, cdy = (this.time * 2.5) % cs;
    ctx.globalAlpha = 0.16;
    ctx.imageSmoothingEnabled = true;
    const [vx0, vy0, vx1, vy1] = camera.viewRect(4);
    for (let ty = Math.floor((vy0 - cdy) / cs); ty * cs + cdy < vy1; ty++) {
      for (let tx = Math.floor((vx0 - cdx) / cs); tx * cs + cdx < vx1; tx++) {
        ctx.drawImage(this.cloud, tx * cs + cdx, ty * cs + cdy, cs, cs);
      }
    }
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = 1;

    // brush preview
    if (opts.brush) {
      const b = opts.brush;
      ctx.strokeStyle = b.color; ctx.lineWidth = 1 / camera.zoom;
      ctx.setLineDash([3 / camera.zoom, 3 / camera.zoom]);
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }

    // vignette in screen space
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (!this._vig || this._vig.w !== this.canvas.width || this._vig.h !== this.canvas.height) {
      const g = ctx.createRadialGradient(this.canvas.width / 2, this.canvas.height / 2, Math.min(this.canvas.width, this.canvas.height) * 0.35,
        this.canvas.width / 2, this.canvas.height / 2, Math.hypot(this.canvas.width, this.canvas.height) * 0.62);
      g.addColorStop(0, 'rgba(20,14,24,0)'); g.addColorStop(1, 'rgba(20,14,24,0.42)');
      this._vig = { w: this.canvas.width, h: this.canvas.height, g };
    }
    ctx.fillStyle = this._vig.g;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
  }

  _drawAnts(col, camera, ctx, z) {
    const [x0, y0, x1, y1] = camera.viewRect(10);
    const sheet = this.assets.ants;
    const n = col.count;
    if (camera.zoom >= 1.25) {
      for (let i = 0; i < n; i++) {
        const x = col.x[i], y = col.y[i];
        if (x < x0 || x > x1 || y < y0 || y > y1) continue;
        let d = Math.round((col.angle[i] / (Math.PI * 2)) * ANT_DIRS) % ANT_DIRS;
        if (d < 0) d += ANT_DIRS;
        const f = WALK[(col.phase[i] | 0) & 3];
        const sx = (col.carry[i] * ANT_FRAMES + f) * ANT_SIZE, sy = d * ANT_SIZE;
        ctx.drawImage(sheet, sx, sy, ANT_SIZE, ANT_SIZE, Math.round(x) - 7, Math.round(y) - 7, ANT_SIZE, ANT_SIZE);
      }
    } else {
      // zoomed out: ants become crisp dots that stay at least ~2 screen px big
      const s = Math.max(2, 2 / camera.zoom);
      ctx.fillStyle = '#21141a';
      for (let i = 0; i < n; i++) {
        const x = col.x[i], y = col.y[i];
        if (x < x0 || x > x1 || y < y0 || y > y1 || col.carry[i]) continue;
        ctx.fillRect(x - s / 2, y - s / 2, s, s);
      }
      for (let i = 0; i < n; i++) {
        const c = col.carry[i];
        if (!c) continue;
        const x = col.x[i], y = col.y[i];
        if (x < x0 || x > x1 || y < y0 || y > y1) continue;
        ctx.fillStyle = '#21141a'; ctx.fillRect(x - s / 2, y - s / 2, s, s);
        ctx.fillStyle = CARRY_DOT[c]; ctx.fillRect(x - s / 2 + s * 0.25, y - s / 2 + s * 0.25, s * 0.6, s * 0.6);
      }
    }
  }

  _drawParticles(ctx, dt) {
    const ps = this.particles;
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i];
      p.x += p.vx; p.y += p.vy; p.life -= dt * (p.kind === 'spark' ? 1.1 : 1.6);
      if (p.life <= 0) { ps[i] = ps[ps.length - 1]; ps.pop(); continue; }
      ctx.globalAlpha = Math.min(1, p.life * 1.5);
      ctx.fillStyle = p.col;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
    }
    ctx.globalAlpha = 1;
  }
}
