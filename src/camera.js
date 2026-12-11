// 2D camera: world-space centre + zoom, with smooth animated zooming towards
// a screen-space anchor (the cursor) and clamping so the map stays in view.

export const ZOOM_STEPS = [0.25, 0.35, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8];

export class Camera {
  constructor(worldW, worldH, viewW = 800, viewH = 600) {
    this.worldW = worldW; this.worldH = worldH;
    this.x = worldW / 2; this.y = worldH / 2;
    this.zoom = 1; this.targetZoom = 1;
    this.anchor = null; // {sx, sy} screen point to keep fixed while zoom animates
    this.maxZoom = 8;
    this.resize(viewW, viewH);
  }

  /** Zoom at which the whole map fits on screen (with a small margin). */
  get fitZoom() { return Math.min(this.viewW / this.worldW, this.viewH / this.worldH) * 0.96; }
  get minZoom() { return Math.min(this.fitZoom, 1); }

  resize(w, h) {
    this.viewW = Math.max(1, w); this.viewH = Math.max(1, h);
    this.zoom = this.clampZoom(this.zoom); this.targetZoom = this.clampZoom(this.targetZoom);
    this.clamp();
  }

  clampZoom(z) { return Math.max(this.minZoom, Math.min(this.maxZoom, z)); }

  screenToWorld(sx, sy) {
    return { x: this.x + (sx - this.viewW / 2) / this.zoom, y: this.y + (sy - this.viewH / 2) / this.zoom };
  }
  worldToScreen(wx, wy) {
    return { x: (wx - this.x) * this.zoom + this.viewW / 2, y: (wy - this.y) * this.zoom + this.viewH / 2 };
  }

  /** Immediately set zoom keeping the world point under (sx, sy) fixed. */
  setZoomAt(z, sx = this.viewW / 2, sy = this.viewH / 2) {
    const before = this.screenToWorld(sx, sy);
    this.zoom = this.clampZoom(z);
    const after = this.screenToWorld(sx, sy);
    this.x += before.x - after.x; this.y += before.y - after.y;
    this.clamp();
  }

  /** Animate to the next/previous zoom step (dir = +1 in, -1 out). */
  stepZoom(dir, sx = this.viewW / 2, sy = this.viewH / 2) {
    const steps = [...new Set([this.minZoom, ...ZOOM_STEPS.filter((z) => z > this.minZoom && z <= this.maxZoom)])].sort((a, b) => a - b);
    const cur = this.targetZoom;
    let next = cur;
    if (dir > 0) next = steps.find((z) => z > cur * 1.01) ?? this.maxZoom;
    else next = [...steps].reverse().find((z) => z < cur * 0.99) ?? this.minZoom;
    this.zoomTo(next, sx, sy);
  }

  zoomTo(z, sx = this.viewW / 2, sy = this.viewH / 2) {
    this.targetZoom = this.clampZoom(z);
    this.anchor = { sx, sy };
  }

  /** Smoothly fly to a world point and zoom level. */
  flyTo(wx, wy, z = this.targetZoom) {
    this.focus = { x: wx, y: wy };
    this.targetZoom = this.clampZoom(z);
    this.anchor = null;
  }

  fit() { this.focus = null; this.x = this.worldW / 2; this.y = this.worldH / 2; this.zoomTo(this.fitZoom); this.anchor = null; }

  pan(dsx, dsy) { this.focus = null; this.x -= dsx / this.zoom; this.y -= dsy / this.zoom; this.clamp(); }

  centerOn(wx, wy) { this.x = wx; this.y = wy; this.clamp(); }

  /** Advance zoom animation. dt in seconds. */
  update(dt) {
    if (this.focus) {
      const k = 1 - Math.exp(-dt * 6);
      this.x += (this.focus.x - this.x) * k; this.y += (this.focus.y - this.y) * k;
      if (Math.hypot(this.focus.x - this.x, this.focus.y - this.y) < 0.5 && Math.abs(this.targetZoom - this.zoom) < 1e-3) this.focus = null;
    }
    if (Math.abs(this.targetZoom - this.zoom) > 1e-4) {
      const k = 1 - Math.exp(-dt * 14);
      // interpolate in log space so zooming feels uniform
      const z = Math.exp(Math.log(this.zoom) + (Math.log(this.targetZoom) - Math.log(this.zoom)) * k);
      const a = this.anchor || { sx: this.viewW / 2, sy: this.viewH / 2 };
      this.setZoomAt(Math.abs(z - this.targetZoom) < 1e-3 ? this.targetZoom : z, a.sx, a.sy);
    }
  }

  /** Keep the view over the map; centre the map when it is smaller than the view. */
  clamp() {
    const hw = this.viewW / 2 / this.zoom, hh = this.viewH / 2 / this.zoom;
    const pad = 40 / this.zoom;
    if (hw * 2 >= this.worldW) this.x = this.worldW / 2;
    else this.x = Math.max(hw - pad, Math.min(this.worldW - hw + pad, this.x));
    if (hh * 2 >= this.worldH) this.y = this.worldH / 2;
    else this.y = Math.max(hh - pad, Math.min(this.worldH - hh + pad, this.y));
  }

  /** Visible world rectangle [x0, y0, x1, y1]. */
  viewRect(margin = 0) {
    const hw = this.viewW / 2 / this.zoom + margin, hh = this.viewH / 2 / this.zoom + margin;
    return [this.x - hw, this.y - hh, this.x + hw, this.y + hh];
  }
}
