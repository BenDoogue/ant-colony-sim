// Entry point: loads assets, wires sim + camera + renderer + UI, runs the loop.
import { Simulation } from './sim.js';
import { Camera } from './camera.js';
import { Renderer, PHER_MODES } from './renderer.js';
import { Input } from './input.js';
import { Minimap } from './minimap.js';
import { UI } from './ui.js';
import { FOOD_TYPES } from './world.js';

const SPEEDS = [1, 2, 4, 8];
const MAX_TICKS_PER_FRAME = 10;
const TOOLS = {
  pan: { r: 0, color: '#f4ead2' },
  food: { r: 12, color: '#f27a7a' },
  wall: { r: 10, color: '#cfd0d4' },
  erase: { r: 12, color: '#f2b85a' },
};

function loadImage(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('failed to load ' + src)); i.src = src; });
}

async function loadAssets() {
  const [ants, sprites, spriteRects] = await Promise.all([
    loadImage('assets/ants.png'), loadImage('assets/sprites.png'), fetch('assets/sprites.json').then((r) => r.json()),
  ]);
  const c = document.createElement('canvas'); c.width = sprites.width; c.height = sprites.height;
  const g = c.getContext('2d'); g.drawImage(sprites, 0, 0);
  const atlasData = g.getImageData(0, 0, c.width, c.height).data;
  return { ants, sprites, spriteRects, atlasData };
}

class App {
  constructor(assets) {
    const params = new URLSearchParams(location.search);
    this.params = params;
    this.canvas = document.getElementById('world');
    this.renderer = new Renderer(this.canvas, assets);
    this.paused = false;
    this.speedIndex = Math.max(0, SPEEDS.indexOf(+params.get('speed') || 1));
    this.tool = 'pan';
    this.brushScale = 1;
    this.foodTypeCursor = 0;
    this.fps = 60; this.frameMs = 16;
    this.acc = 0;
    this.started = false;
    const seed = params.get('seed') || Math.floor(Math.random() * 1e9).toString(36);
    const ants = +params.get('ants') || undefined;
    this.sim = new Simulation({ seed, ...(ants ? { initialAnts: ants } : {}) });
    this.seedLabel = seed;
    this.camera = new Camera(this.sim.world.width, this.sim.world.height, innerWidth, innerHeight);
    this.minimap = new Minimap(document.getElementById('minimap'), this);
    this.input = new Input(this, this.canvas);
    this.ui = new UI(this);
    this._onResize();
    addEventListener('resize', () => this._onResize());
    this._setWorld();
    this.camera.zoom = this.camera.targetZoom = this.camera.fitZoom;
    this.camera.fit();
  }

  get speed() { return SPEEDS[this.speedIndex]; }

  _onResize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.renderer.resize(innerWidth, innerHeight, dpr);
    this.camera.resize(innerWidth, innerHeight);
  }

  _setWorld() {
    this.renderer.setWorld(this.sim.world);
    this.minimap.setWorld(this.sim.world, this.renderer);
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.ui.hideTitle();
    // swoop in towards the nest
    const n = this.sim.world.nest;
    this.camera.flyTo(n.x, n.y, 2);
  }

  newWorld(seed) {
    this.seedLabel = seed ?? Math.floor(Math.random() * 1e9).toString(36);
    this.sim.reset(this.seedLabel);
    this._setWorld();
    const n = this.sim.world.nest;
    this.camera.flyTo(n.x, n.y, Math.max(1.5, this.camera.targetZoom));
    this.ui.toast(`New map · seed ${this.seedLabel}`);
    const url = new URL(location.href); url.searchParams.set('seed', this.seedLabel); history.replaceState(null, '', url);
  }

  togglePause() { this.paused = !this.paused; this.ui.toast(this.paused ? 'Paused' : 'Running'); this.ui.sync(); }
  cycleSpeed(dir = 1) { this.speedIndex = (this.speedIndex + dir + SPEEDS.length) % SPEEDS.length; this.ui.toast(`Speed ${this.speed}x`); this.ui.sync(); }
  setSpeed(i) { this.speedIndex = i; this.ui.toast(`Speed ${this.speed}x`); this.ui.sync(); }
  cyclePheromones() {
    this.renderer.pherMode = (this.renderer.pherMode + 1) % PHER_MODES.length;
    const label = { both: 'Pheromones: food + home', food: 'Pheromones: food trail only', home: 'Pheromones: home trail only', off: 'Pheromones hidden' }[PHER_MODES[this.renderer.pherMode]];
    this.ui.toast(label); this.ui.sync();
  }
  setTool(t) { this.tool = t; this.ui.sync(); if (t !== 'pan') this.ui.toast({ food: 'Food tool: click / drag to drop food', wall: 'Rock tool: paint obstacles', erase: 'Eraser: remove rocks and food' }[t]); }

  brush() {
    const t = TOOLS[this.tool];
    return { r: t.r * this.brushScale, color: t.color };
  }

  paintAt(sx, sy) {
    const p = this.camera.screenToWorld(sx, sy), w = this.sim.world, r = this.brush().r;
    if (this.tool === 'food') {
      if (!this._paintStroke || performance.now() - this._paintStroke > 600) this.foodTypeCursor = (this.foodTypeCursor + 1) % FOOD_TYPES.length;
      this._paintStroke = performance.now();
      w.paintFood(p.x, p.y, r, this.foodTypeCursor);
    } else if (this.tool === 'wall') w.paintWall(p.x, p.y, r);
    else if (this.tool === 'erase') w.erase(p.x, p.y, r);
    if (this.tool === 'wall' || this.tool === 'erase') this.minimapDirtyAt = performance.now();
  }

  /** Returns true if the key was handled. */
  onKey(k, e) {
    if (!this.started && k !== 'F12') { this.start(); return true; }
    if (this.ui.helpOpen && (k === 'Escape' || k === 'h' || k === '?')) { this.ui.toggleHelp(false); return true; }
    switch (k) {
      case ' ': if (this.input.drag) return false; this.togglePause(); return true;
      case '1': case '2': case '3': case '4': this.setSpeed(+k - 1); return true;
      case 'p': this.cyclePheromones(); return true;
      case 'h': case '?': this.ui.toggleHelp(); return true;
      case 'm': this.ui.toggleMinimap(); return true;
      case 'n': this.newWorld(); return true;
      case 'v': this.setTool('pan'); return true;
      case 'f': this.setTool('food'); return true;
      case 'r': this.setTool('wall'); return true;
      case 'e': this.setTool('erase'); return true;
      case '+': case '=': this.camera.stepZoom(1); return true;
      case '-': case '_': this.camera.stepZoom(-1); return true;
      case '0': this.camera.fit(); return true;
      case 'c': { const n = this.sim.world.nest; this.camera.flyTo(n.x, n.y, Math.max(2, this.camera.targetZoom)); return true; }
      case '[': this.brushScale = Math.max(0.4, this.brushScale / 1.25); this.ui.toast(`Brush ${Math.round(this.brushScale * 100)}%`); return true;
      case ']': this.brushScale = Math.min(4, this.brushScale * 1.25); this.ui.toast(`Brush ${Math.round(this.brushScale * 100)}%`); return true;
      case 'Escape': this.setTool('pan'); return true;
      default: return false;
    }
  }

  frame(now) {
    const dt = Math.min(0.1, (now - (this.last || now)) / 1000);
    this.last = now;
    if (dt > 0) { this.frameMs += (dt * 1000 - this.frameMs) * 0.08; this.fps = 1000 / this.frameMs; }

    this.input.update(dt);
    this.camera.update(dt);
    if (!this.paused) {
      this.acc += dt * 60 * this.speed;
      let n = Math.floor(this.acc);
      this.acc -= n;
      if (n > MAX_TICKS_PER_FRAME) n = MAX_TICKS_PER_FRAME;
      for (let i = 0; i < n; i++) this.sim.step();
    }
    let brush = null;
    if (this.tool !== 'pan' && this.input.hover) {
      const p = this.camera.screenToWorld(this.input.hover.x, this.input.hover.y);
      brush = { x: p.x, y: p.y, ...this.brush() };
    }
    this.renderer.draw(this.sim, this.camera, dt, { brush });
    if (this.minimapDirtyAt && now - this.minimapDirtyAt > 300) { this.minimap.dirty = true; this.minimapDirtyAt = 0; }
    if (this.renderer.frame % 3 === 0 && this.ui.minimapOpen) this.minimap.draw();
    this.ui.update(now);
    requestAnimationFrame((t) => this.frame(t));
  }

  /** Snapshot used by the end-to-end tests. */
  getStats() {
    return {
      tick: this.sim.tick, delivered: this.sim.stats.delivered, ants: this.sim.colony.count,
      foodLeft: this.sim.world.totalFood, fps: this.fps, zoom: this.camera.zoom,
      camX: this.camera.x, camY: this.camera.y, paused: this.paused, speed: this.speed, seed: this.seedLabel,
    };
  }
}

async function boot() {
  const loading = document.getElementById('loading');
  try {
    await document.fonts?.ready;
    const assets = await loadAssets();
    const app = new App(assets);
    window.antSim = app;
    loading.classList.add('hidden');
    if (app.params.get('autostart') === '1') app.start();
    requestAnimationFrame((t) => app.frame(t));
  } catch (err) {
    console.error(err);
    loading.textContent = 'Could not start: ' + err.message + ' (serve the folder over http, e.g. python3 -m http.server)';
  }
}
boot();
