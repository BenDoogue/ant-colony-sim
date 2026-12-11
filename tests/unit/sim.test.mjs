// Headless unit tests for the simulation core (run: npm test  /  node --test tests/unit/)
import test from 'node:test';
import assert from 'node:assert/strict';
import { Simulation } from '../../src/sim.js';
import { World } from '../../src/world.js';
import { PheromoneField } from '../../src/pheromone.js';
import { Colony, FORAGE, RETURN } from '../../src/colony.js';
import { mulberry32, ValueNoise, toSeed } from '../../src/rng.js';
import { PHEROMONE } from '../../src/config.js';

test('rng is deterministic and in [0,1)', () => {
  const a = mulberry32(42), b = mulberry32(42);
  for (let i = 0; i < 1000; i++) {
    const v = a();
    assert.equal(v, b());
    assert.ok(v >= 0 && v < 1);
  }
  assert.equal(toSeed('meadow'), toSeed('meadow'));
  assert.notEqual(toSeed('meadow'), toSeed('meadow2'));
  const n = new ValueNoise(3);
  for (let i = 0; i < 200; i++) { const v = n.fbm(i * 0.37, i * 0.11); assert.ok(v >= 0 && v <= 1); }
});

test('world generation is seeded, sealed and has reachable food', () => {
  const w1 = new World({ seed: 7 }).generate(), w2 = new World({ seed: 7 }).generate();
  assert.deepEqual(w1.nest, w2.nest);
  assert.equal(w1.totalFood, w2.totalFood);
  assert.ok(w1.totalFood > 500, 'plenty of food placed');
  assert.ok(w1.clusters.length >= 5, 'several food clusters');
  // borders are rock
  for (let x = 0; x < w1.gw; x++) { assert.equal(w1.wall[x], 1); assert.equal(w1.wall[(w1.gh - 1) * w1.gw + x], 1); }
  // nest is open, every food cell is reachable from the nest
  assert.equal(w1.isWall(w1.nest.x, w1.nest.y), false);
  for (let i = 0; i < w1.food.length; i++) if (w1.food[i]) assert.equal(w1.reachable[i], 1);
  // rock coverage stays sensible
  let walls = 0; for (const v of w1.wall) walls += v;
  const pct = walls / w1.wall.length;
  assert.ok(pct > 0.08 && pct < 0.3, `rock coverage ${pct}`);
});

test('food bookkeeping: take, paint, erase', () => {
  const w = new World({ seed: 11 }).generate();
  const i = w.food.findIndex((v) => v > 0);
  const before = w.totalFood, amt = w.food[i];
  assert.ok(w.takeFood(i) > 0);
  assert.equal(w.food[i], amt - 1);
  assert.equal(w.totalFood, before - 1);
  const x = w.nest.x + 60, y = w.nest.y;
  const t0 = w.totalFood;
  w.paintFood(x, y, 10, 2);
  assert.ok(w.totalFood > t0, 'painting food adds food');
  w.erase(x, y, 14);
  assert.equal(w.totalFood, t0, 'erasing removes exactly the painted food');
  // walls cannot be painted on the nest
  w.paintWall(w.nest.x, w.nest.y, 6);
  assert.equal(w.isWall(w.nest.x, w.nest.y), false);
  assert.ok(w.paintWall(x, y, 8));
  assert.equal(w.isWall(x, y), true);
  w.erase(x, y, 10);
  assert.equal(w.isWall(x, y), false);
});

test('pheromones evaporate and diffuse but never enter rock', () => {
  const gw = 32, gh = 32, f = new PheromoneField(gw, gh);
  const wall = new Uint8Array(gw * gh);
  wall[10 * gw + 11] = 1;
  const c = 10 * gw + 10;
  f.deposit(f.food, c, 2);
  f.deposit(f.food, c, 2);
  assert.ok(f.food[c] <= PHEROMONE.max && f.food[c] >= 2, 'deposit keeps the strongest mark (+ reinforcement), capped');
  const t0 = f.total(f.food);
  for (let k = 0; k < 10; k++) f.update(wall);
  const t1 = f.total(f.food);
  assert.ok(t1 < t0, 'total decays');
  assert.ok(f.food[c + gw] > 0, 'spreads to neighbours');
  assert.equal(f.food[10 * gw + 11], 0, 'rock holds no pheromone');
  for (let k = 0; k < 3000; k++) f.update(wall);
  assert.equal(f.total(f.food), 0, 'fully evaporates eventually');
});

test('ants find food and deliver it to the nest (fixed seed)', () => {
  const sim = new Simulation({ seed: 'unit-test' });
  const start = sim.world.totalFood;
  sim.run(4000);
  assert.ok(sim.colony.count > 200, 'ants emerged');
  assert.ok(sim.stats.pickups > 50, `pickups ${sim.stats.pickups}`);
  assert.ok(sim.stats.delivered > 30, `delivered ${sim.stats.delivered}`);
  assert.ok(sim.world.totalFood < start, 'food on the map is consumed');
  const d1 = sim.stats.delivered;
  sim.run(3000);
  assert.ok(sim.stats.delivered > d1 + 50, 'deliveries keep rising once trails form');
  // trails exist: food pheromone is present
  assert.ok(sim.field.total(sim.field.food) > 10);
});

test('simulation is deterministic for a given seed', () => {
  const a = new Simulation({ seed: 99 }).run(1500), b = new Simulation({ seed: 99 }).run(1500);
  assert.equal(a.stats.delivered, b.stats.delivered);
  assert.equal(a.colony.count, b.colony.count);
  assert.equal(a.colony.x[5], b.colony.x[5]);
});

test('ants never walk inside rock', () => {
  const sim = new Simulation({ seed: 'rocks' });
  for (let k = 0; k < 2500; k++) {
    sim.step();
    if (k % 50 === 0) {
      const c = sim.colony;
      for (let i = 0; i < c.count; i++) assert.equal(sim.world.isWall(c.x[i], c.y[i]), false, `ant ${i} in rock at tick ${k}`);
    }
  }
});

test('colony grows from delivered food and respects capacity', () => {
  const sim = new Simulation({ seed: 'grow', initialAnts: 50, maxAnts: 80 });
  sim.run(9000);
  assert.ok(sim.colony.count > 50, 'new ants hatched');
  assert.ok(sim.colony.count <= 80, 'capacity respected');
});

test('state machine: carrying ants return, foragers forage', () => {
  const sim = new Simulation({ seed: 'states' }).run(3000);
  const c = sim.colony;
  for (let i = 0; i < c.count; i++) {
    if (c.carry[i]) assert.equal(c.state[i], RETURN);
    if (c.state[i] === FORAGE) assert.equal(c.carry[i], 0);
  }
  assert.ok(new Colony(10).capacity === 10);
});
