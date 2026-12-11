// Mouse / touch / keyboard input: pan (drag, WASD/arrows), zoom (wheel, pinch,
// +/-), painting tools (food / rocks / erase) and keyboard shortcuts.

const PAN_SPEED = 700; // screen px per second for keyboard panning

export class Input {
  constructor(app, canvas) {
    this.app = app;
    this.canvas = canvas;
    this.keys = new Set();
    this.pointers = new Map();
    this.drag = null;      // {mode: 'pan'|'paint', lastX, lastY}
    this.pinch = null;
    this.hover = null;     // last pointer pos in screen px
    this.spaceHeld = false;
    this._bind();
  }

  _local(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  _bind() {
    const c = this.canvas, app = this.app;
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      const p = this._local(e);
      this.pointers.set(e.pointerId, p);
      if (this.pointers.size === 2) { // start pinch
        const [a, b] = [...this.pointers.values()];
        this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: app.camera.zoom, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
        this.drag = null;
        return;
      }
      const paint = e.button === 0 && app.tool !== 'pan' && !e.shiftKey && !this.keys.has(' ');
      this.drag = { mode: paint ? 'paint' : 'pan', lastX: p.x, lastY: p.y, moved: 0 };
      if (paint) app.paintAt(p.x, p.y);
      c.classList.toggle('grabbing', !paint);
    });
    c.addEventListener('pointermove', (e) => {
      const p = this._local(e);
      this.hover = p;
      if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, p);
      if (this.pinch && this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
        app.camera.pan(cx - this.pinch.cx, cy - this.pinch.cy);
        app.camera.setZoomAt(this.pinch.zoom * (d / this.pinch.d), cx, cy);
        app.camera.targetZoom = app.camera.zoom;
        this.pinch.cx = cx; this.pinch.cy = cy;
        return;
      }
      if (!this.drag) return;
      const dx = p.x - this.drag.lastX, dy = p.y - this.drag.lastY;
      this.drag.moved += Math.abs(dx) + Math.abs(dy);
      if (this.drag.mode === 'pan') app.camera.pan(dx, dy);
      else app.paintAt(p.x, p.y);
      this.drag.lastX = p.x; this.drag.lastY = p.y;
    });
    const end = (e) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = null;
      if (this.pointers.size === 0) { this.drag = null; c.classList.remove('grabbing'); }
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('pointerleave', () => { this.hover = null; });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const p = this._local(e);
      if (e.ctrlKey) { // trackpad pinch: continuous
        const z = app.camera.zoom * Math.exp(-e.deltaY * 0.01);
        app.camera.setZoomAt(z, p.x, p.y); app.camera.targetZoom = app.camera.zoom;
      } else {
        this._wheelAcc = (this._wheelAcc || 0) + (e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY);
        if (Math.abs(this._wheelAcc) >= 40) {
          app.camera.stepZoom(this._wheelAcc > 0 ? -1 : 1, p.x, p.y);
          this._wheelAcc = 0;
        }
      }
    }, { passive: false });

    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (app.onKey(k, e)) { e.preventDefault(); return; }
      this.keys.add(k);
      if (k.startsWith('Arrow') || k === ' ') e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      this.keys.delete(k);
    });
    window.addEventListener('blur', () => this.keys.clear());
  }

  /** Keyboard panning, called every frame. */
  update(dt) {
    let dx = 0, dy = 0;
    const k = this.keys;
    if (k.has('a') || k.has('ArrowLeft')) dx += 1;
    if (k.has('d') || k.has('ArrowRight')) dx -= 1;
    if (k.has('w') || k.has('ArrowUp')) dy += 1;
    if (k.has('s') || k.has('ArrowDown')) dy -= 1;
    if (dx || dy) {
      const boost = k.has('Shift') ? 2.2 : 1;
      this.app.camera.pan(dx * PAN_SPEED * boost * dt, dy * PAN_SPEED * boost * dt);
    }
  }
}
