// Simulation = world + pheromone field + colony + a seeded RNG.
// DOM-free so it can be unit-tested under Node.
import { World } from './world.js';
import { PheromoneField } from './pheromone.js';
import { Colony } from './colony.js';
import { mulberry32, toSeed } from './rng.js';
import { COLONY, FOOD, PHEROMONE, WORLD_W, WORLD_H } from './config.js';

export class Simulation {
  constructor(opts = {}) {
    this.opts = { width: WORLD_W, height: WORLD_H, initialAnts: COLONY.initialAnts, maxAnts: COLONY.maxAnts, ...opts };
    this.listeners = [];
    this.reset(opts.seed ?? 1);
  }

  reset(seed) {
    this.seed = toSeed(seed);
    const { width, height, initialAnts, maxAnts } = this.opts;
    this.world = new World({ width, height, seed: this.seed }).generate();
    this.field = new PheromoneField(this.world.gw, this.world.gh);
    this.colony = new Colony(maxAnts);
    this.colony.pending = initialAnts;
    this.rng = mulberry32(this.seed * 2654435761);
    this.tick = 0;
    this.stats = { delivered: 0, pickups: 0, born: 0, clustersSpawned: 0 };
    this.events = [];
    return this;
  }

  /** Lightweight event hook used by the renderer for particles. */
  emit(type, x, y, data) {
    if (this.events.length < 256) this.events.push({ type, x, y, data, tick: this.tick });
  }

  step() {
    this.colony.step(this);
    this.tick++;
    if (this.tick % PHEROMONE.interval === 0) this.field.update(this.world.wall);
    if (this.tick % FOOD.respawnCheck === 0 && this.world.totalFood < this.world.initialFood * FOOD.respawnBelow) {
      this.world.refreshReachability();
      this.world.pruneClusters();
      if (this.world.spawnFoodCluster(260, 1100)) this.stats.clustersSpawned++;
    }
  }

  run(ticks) { for (let k = 0; k < ticks; k++) this.step(); return this; }
}
