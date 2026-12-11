// The ants, stored as a structure-of-arrays for speed (1000+ ants at 60 fps).
//
// Each ant is a tiny state machine:
//   FORAGE  - wander outwards, laying "home" pheromone, following "food" pheromone
//   RETURN  - carrying food: follow "home" pheromone back, laying "food" pheromone
//   LOST    - searched too long without food: head home (follow "home"), lay nothing
//
// Steering = three forward antennae (left / centre / right) sampling the grid,
// plus an Ornstein-Uhlenbeck style random turn so every path is procedural and curvy.
import { ANT, PHEROMONE, COLONY, CELL } from './config.js';

export const FORAGE = 0, RETURN = 1, LOST = 2;
const TAU = Math.PI * 2;

export class Colony {
  constructor(capacity = COLONY.maxAnts) {
    this.capacity = capacity;
    this.count = 0;
    this.x = new Float32Array(capacity);
    this.y = new Float32Array(capacity);
    this.angle = new Float32Array(capacity);
    this.turn = new Float32Array(capacity);
    this.timer = new Float32Array(capacity);   // ticks since leaving nest / food
    this.phase = new Float32Array(capacity);   // walk-cycle animation
    this.pace = new Float32Array(capacity);    // per-ant speed multiplier (individuality)
    this.lane = new Float32Array(capacity);    // per-ant left/right preference -> wider, natural trails
    this.scout = new Uint8Array(capacity);     // scouts ignore food trails and keep exploring
    this.state = new Uint8Array(capacity);
    this.carry = new Uint8Array(capacity);     // 0 = nothing, else food type + 1
    this.pending = 0;                          // ants still to emerge from the nest
    this.spawnBudget = 0;
    // Lookup table for trail strength vs. age.
    this.depositLUT = new Float32Array(ANT.depositMaxAge + 1);
    for (let t = 0; t <= ANT.depositMaxAge; t++) this.depositLUT[t] = ANT.depositStrength * Math.exp(-t / ANT.depositFalloff);
  }

  spawn(nest, rng) {
    if (this.count >= this.capacity) return -1;
    const i = this.count++;
    const a = rng() * TAU;
    this.x[i] = nest.x + Math.cos(a) * 3;
    this.y[i] = nest.y + Math.sin(a) * 3;
    this.angle[i] = a;
    this.turn[i] = 0;
    this.timer[i] = 0;
    this.phase[i] = rng() * 4;
    this.pace[i] = 0.82 + rng() * 0.36;
    this.lane[i] = (rng() - 0.5) * 2 * ANT.laneBias;
    this.scout[i] = rng() < ANT.scoutShare ? 1 : 0;
    this.state[i] = FORAGE;
    this.carry[i] = 0;
    return i;
  }

  /** Advance every ant by one tick. */
  step(sim) {
    const { world, field, rng, stats } = sim;
    const { nest } = world;
    const wall = world.wall, food = world.food;
    const gw = world.gw;
    const W = world.width, H = world.height;
    const sd = ANT.sensorDist, sa = ANT.sensorAngle, wp = ANT.wallProbe;
    const thr = PHEROMONE.threshold;
    const homeR2 = (nest.r + ANT.homeSense) ** 2, dropR2 = nest.r * nest.r;

    // Release queued ants a few at a time so they stream out of the nest.
    for (let k = 0; k < COLONY.releasePerTick && this.pending > 0; k++) {
      if (this.spawn(nest, rng) < 0) { this.pending = 0; break; }
      this.pending--;
    }

    const cell = (x, y) => {
      if (x < 0 || y < 0 || x >= W || y >= H) return -1;
      return ((y / CELL) | 0) * gw + ((x / CELL) | 0);
    };

    for (let i = 0; i < this.count; i++) {
      let x = this.x[i], y = this.y[i], a = this.angle[i];
      let st = this.state[i];
      const t = ++this.timer[i];

      // --- sense -----------------------------------------------------------
      const aL = a - sa, aR = a + sa;
      const iL = cell(x + Math.cos(aL) * sd, y + Math.sin(aL) * sd);
      const iC = cell(x + Math.cos(a) * sd, y + Math.sin(a) * sd);
      const iR = cell(x + Math.cos(aR) * sd, y + Math.sin(aR) * sd);
      let steer = 0;
      let calm = 1; // how much random wobble to allow

      if (st === FORAGE && (
        (iC >= 0 && food[iC]) || (iL >= 0 && food[iL]) || (iR >= 0 && food[iR]))) {
        // Food in reach of an antenna: go straight for it.
        steer = iC >= 0 && food[iC] ? 0 : (iL >= 0 && food[iL] ? -1.6 : 1.6);
        calm = 0.2;
      } else {
        const dx = nest.x - x, dy = nest.y - y;
        const d2 = dx * dx + dy * dy;
        if (st !== FORAGE && d2 < homeR2) {
          // Close to home: the nest's own scent takes over.
          let diff = Math.atan2(dy, dx) - a;
          diff -= Math.round(diff / TAU) * TAU;
          steer = Math.max(-1.5, Math.min(1.5, diff * 2.5));
          calm = 0.3;
        } else if (rng() > ANT.explore && !(st === FORAGE && this.scout[i])) {
          const layer = st === FORAGE ? field.food : field.home;
          // Noisy antennae: each reading is jittered, so ants spread out across
          // a trail instead of marching in perfect single file.
          const nz = ANT.senseNoise;
          const lb = this.lane[i];
          const L = iL >= 0 && !wall[iL] ? layer[iL] * (1 + lb + (rng() - 0.5) * nz) : -1;
          const C = iC >= 0 && !wall[iC] ? layer[iC] * (1 + (rng() - 0.5) * nz) : -1;
          const R = iR >= 0 && !wall[iR] ? layer[iR] * (1 - lb + (rng() - 0.5) * nz) : -1;
          const m = Math.max(L, C, R);
          if (m > thr) {
            if (C >= L && C >= R) steer = 0;
            else steer = L > R ? -1 : 1;
            calm = 1;
          }
        }
      }

      // --- obstacle avoidance (short probes) --------------------------------
      const pL = cell(x + Math.cos(a - 0.7) * wp, y + Math.sin(a - 0.7) * wp);
      const pC = cell(x + Math.cos(a) * wp, y + Math.sin(a) * wp);
      const pR = cell(x + Math.cos(a + 0.7) * wp, y + Math.sin(a + 0.7) * wp);
      const wL = pL < 0 || wall[pL], wC = pC < 0 || wall[pC], wR = pR < 0 || wall[pR];
      if (wC || wL || wR) {
        if (wC && wL && wR) steer = this.turn[i] >= 0 ? 3 : -3;
        else if (wL && !wR) steer = 2;
        else if (wR && !wL) steer = -2;
        else if (wC) steer = this.turn[i] >= 0 ? 2 : -2;
      }

      // --- move: smoothed random walk + steering ----------------------------
      let tv = this.turn[i] * ANT.turnDamping + (rng() - 0.5) * ANT.wander * calm;
      this.turn[i] = tv;
      a += tv + steer * ANT.turnRate;
      if (st !== FORAGE) {
        // Real ants keep a rough sense of where home is (path integration).
        let diff = Math.atan2(nest.y - y, nest.x - x) - a;
        diff -= Math.round(diff / TAU) * TAU;
        a += diff * ANT.homeBias;
      }
      const speed = ANT.speed * this.pace[i] * (st === RETURN ? 0.92 : 1);
      let nx = x + Math.cos(a) * speed, ny = y + Math.sin(a) * speed;
      let ni = cell(nx, ny);
      const cur = cell(x, y);
      if ((ni < 0 || wall[ni]) && !(cur >= 0 && wall[cur])) { // (ants buried by a freshly painted rock may walk out)
        // Bumped into rock: try a few deflections, else turn around.
        const dir = rng() < 0.5 ? 1 : -1;
        let moved = false;
        for (const k of [0.6, -0.6, 1.2, -1.2, 1.9, -1.9]) {
          const b = a + k * dir;
          const bx = x + Math.cos(b) * speed, by = y + Math.sin(b) * speed;
          const bi = cell(bx, by);
          if (bi >= 0 && !wall[bi]) { a = b; nx = bx; ny = by; ni = bi; moved = true; break; }
        }
        if (!moved) { a += Math.PI; nx = x; ny = y; ni = cell(x, y); }
        this.turn[i] = 0;
      }
      x = nx; y = ny;
      if (a > Math.PI) a -= TAU; else if (a < -Math.PI) a += TAU;
      this.phase[i] += speed * 0.32;

      // --- interact with the world -----------------------------------------
      if (ni >= 0) {
        if (st === FORAGE) {
          if (food[ni]) {
            this.carry[i] = world.takeFood(ni);
            st = RETURN; this.timer[i] = 0;
            a += Math.PI; this.turn[i] = 0;
            stats.pickups++;
            sim.emit('pickup', x, y, this.carry[i]);
          } else if (t <= ANT.depositMaxAge) {
            field.deposit(field.home, ni, this.depositLUT[t | 0]);
          }
          if (t > ANT.lostAfter && st === FORAGE) st = LOST;
        } else if (st === RETURN && t <= ANT.depositMaxAge) {
          field.deposit(field.food, ni, this.depositLUT[t | 0]);
        }
        if (st !== FORAGE) {
          const dx = x - nest.x, dy = y - nest.y;
          if (dx * dx + dy * dy < dropR2) {
            if (this.carry[i]) {
              stats.delivered++; this.spawnBudget++;
              sim.emit('deliver', nest.x, nest.y, this.carry[i]);
            }
            this.carry[i] = 0; st = FORAGE; this.timer[i] = 0;
            a += Math.PI + (rng() - 0.5) * 1.2;
          }
        }
      }
      this.x[i] = x; this.y[i] = y; this.angle[i] = a; this.state[i] = st;
    }

    // Food delivered grows the colony.
    while (this.spawnBudget >= COLONY.spawnCost && this.count < this.capacity) {
      this.spawnBudget -= COLONY.spawnCost;
      this.spawn(nest, rng);
      stats.born++;
    }
    if (this.count >= this.capacity) this.spawnBudget = Math.min(this.spawnBudget, COLONY.spawnCost);
  }
}
