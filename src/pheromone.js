// Two pheromone layers on the world grid:
//   home - laid by foragers on the way out, so loaded ants can find the nest
//   food - laid by loaded ants on the way back, so foragers can find the food
// Both evaporate and diffuse every few ticks (one fused pass per layer).
import { PHEROMONE } from './config.js';

export class PheromoneField {
  constructor(gw, gh) {
    this.gw = gw; this.gh = gh;
    const n = gw * gh;
    this.home = new Float32Array(n);
    this.food = new Float32Array(n);
    this._tmp = new Float32Array(n);
  }

  clear() { this.home.fill(0); this.food.fill(0); }

  /**
   * Deposit keeps the *strongest* recent mark plus a little reinforcement.
   * Pure accumulation would saturate busy trails and erase the gradient that
   * tells ants which way the food (or the nest) is; max-blending preserves it.
   */
  deposit(layer, i, amount) {
    const cur = layer[i];
    const v = (cur > amount ? cur : amount) + amount * PHEROMONE.reinforce;
    layer[i] = v > PHEROMONE.max ? PHEROMONE.max : v;
  }

  /** Evaporate + diffuse both layers. Walls never hold pheromone. */
  update(wall, evaporate = PHEROMONE.evaporate, diffuse = PHEROMONE.diffuse) {
    this.home = this._step(this.home, wall, evaporate, diffuse);
    this.food = this._step(this.food, wall, evaporate, diffuse);
  }

  _step(src, wall, evap, k) {
    const { gw, gh } = this;
    const dst = this._tmp;
    dst.fill(0, 0, gw); dst.fill(0, (gh - 1) * gw);
    for (let y = 1; y < gh - 1; y++) {
      let i = y * gw;
      dst[i] = 0; dst[i + gw - 1] = 0;
      for (let x = 1; x < gw - 1; x++) {
        i = y * gw + x;
        if (wall[i]) { dst[i] = 0; continue; }
        const v = src[i];
        const avg = (src[i - 1] + src[i + 1] + src[i - gw] + src[i + gw]) * 0.25;
        const nv = (v + k * (avg - v)) * evap;
        dst[i] = nv < 1e-4 ? 0 : nv;
      }
    }
    this._tmp = src; // swap buffers
    return dst;
  }

  total(layer) { let s = 0; for (let i = 0; i < layer.length; i++) s += layer[i]; return s; }
}
