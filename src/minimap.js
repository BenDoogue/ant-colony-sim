// Minimap: scaled terrain + food + ants + the camera's viewport. Click/drag to jump.
export class Minimap {
  constructor(canvas, app) {
    this.canvas = canvas; this.app = app;
    this.ctx = canvas.getContext('2d');
    this.base = null;
    this.dirty = true;
    let dragging = false;
    const jump = (e) => {
      const r = canvas.getBoundingClientRect();
      const w = app.sim.world;
      const x = ((e.clientX - r.left) / r.width) * w.width, y = ((e.clientY - r.top) / r.height) * w.height;
      app.camera.centerOn(x, y);
    };
    canvas.addEventListener('pointerdown', (e) => { dragging = true; canvas.setPointerCapture(e.pointerId); jump(e); });
    canvas.addEventListener('pointermove', (e) => { if (dragging) jump(e); });
    canvas.addEventListener('pointerup', () => { dragging = false; });
  }

  setWorld(world, renderer) {
    const W = 220, H = Math.round((220 * world.height) / world.width);
    this.canvas.width = W; this.canvas.height = H;
    this.renderer = renderer;
    this.dirty = true;
  }

  draw() {
    const { ctx, canvas, app } = this;
    const r = this.renderer, w = app.sim.world, cam = app.camera;
    const W = canvas.width, H = canvas.height, sx = W / w.width, sy = H / w.height;
    if (this.dirty || !this.base) {
      this.base = this.base || document.createElement('canvas');
      this.base.width = W; this.base.height = H;
      const b = this.base.getContext('2d');
      b.imageSmoothingEnabled = true; b.imageSmoothingQuality = 'high';
      b.drawImage(r.ground, 0, 0, W, H);
      this.dirty = false;
    }
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.base, 0, 0);
    ctx.globalAlpha = 0.9; ctx.drawImage(r.pher, 0, 0, W, H); ctx.globalAlpha = 1;
    ctx.drawImage(r.foodLayer, 0, 0, W, H);
    // ants (sampled)
    const col = app.sim.colony, step = Math.max(1, Math.floor(col.count / 500));
    ctx.fillStyle = '#1d1420';
    for (let i = 0; i < col.count; i += step) ctx.fillRect(col.x[i] * sx - 0.5, col.y[i] * sy - 0.5, 1, 1);
    // nest
    ctx.fillStyle = '#f2b85a';
    ctx.fillRect(w.nest.x * sx - 2, w.nest.y * sy - 2, 4, 4);
    // viewport
    const [x0, y0, x1, y1] = cam.viewRect();
    ctx.strokeStyle = '#f4ead2'; ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(Math.max(0, x0) * sx) + 0.5, Math.round(Math.max(0, y0) * sy) + 0.5,
      Math.round((Math.min(w.width, x1) - Math.max(0, x0)) * sx) - 1, Math.round((Math.min(w.height, y1) - Math.max(0, y0)) * sy) - 1);
  }
}
