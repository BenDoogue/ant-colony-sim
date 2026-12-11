import test from 'node:test';
import assert from 'node:assert/strict';
import { Camera } from '../../src/camera.js';

test('zoom is clamped between whole-map fit and max', () => {
  const cam = new Camera(2048, 1344, 1280, 720);
  cam.setZoomAt(100); assert.equal(cam.zoom, cam.maxZoom);
  cam.setZoomAt(0.0001); assert.equal(cam.zoom, cam.minZoom);
  assert.ok(cam.minZoom <= cam.fitZoom + 1e-9, 'can zoom out far enough to see the whole map');
  const [x0, y0, x1, y1] = cam.viewRect();
  assert.ok(x1 - x0 >= 2048 && y1 - y0 >= 1344 * 0.99, 'whole map visible at min zoom');
});

test('zooming keeps the point under the cursor fixed', () => {
  const cam = new Camera(2048, 1344, 1280, 720);
  cam.setZoomAt(2); cam.centerOn(1000, 700);
  const before = cam.screenToWorld(300, 200);
  cam.setZoomAt(4, 300, 200);
  const after = cam.screenToWorld(300, 200);
  assert.ok(Math.abs(before.x - after.x) < 1e-6 && Math.abs(before.y - after.y) < 1e-6);
});

test('zoom steps animate to discrete levels', () => {
  const cam = new Camera(2048, 1344, 1280, 720);
  cam.setZoomAt(1); cam.targetZoom = 1;
  cam.stepZoom(1);
  assert.equal(cam.targetZoom, 1.5);
  for (let i = 0; i < 120; i++) cam.update(1 / 60);
  assert.ok(Math.abs(cam.zoom - 1.5) < 1e-3);
  cam.stepZoom(-1); cam.stepZoom(-1);
  assert.equal(cam.targetZoom, 0.75);
});

test('panning is clamped to the map and world/screen transforms invert', () => {
  const cam = new Camera(2048, 1344, 1280, 720);
  cam.setZoomAt(2);
  cam.pan(1e6, 1e6);
  const [x0, y0] = cam.viewRect();
  assert.ok(x0 >= -40 && y0 >= -40, 'cannot pan far off the map');
  const s = cam.worldToScreen(500, 600), w = cam.screenToWorld(s.x, s.y);
  assert.ok(Math.abs(w.x - 500) < 1e-9 && Math.abs(w.y - 600) < 1e-9);
});
