// Tunable constants for the simulation. Units: world pixels and simulation ticks
// (the sim runs at 60 ticks per second at 1x speed).
export const CELL = 4;                 // pheromone / wall / food grid cell size in world px
export const WORLD_W = 2048;
export const WORLD_H = 1344;

export const ANT = {
  speed: 0.8,            // px per tick
  sensorDist: 9,         // how far ahead the three antennae sample
  sensorAngle: 0.55,     // radians either side of heading
  wallProbe: 6,          // short probe for obstacle avoidance
  turnRate: 0.16,        // steering towards stronger pheromone (rad/tick)
  wander: 0.035,         // random angular acceleration (procedural wobble)
  turnDamping: 0.9,      // smooths the random walk into curvy paths
  senseNoise: 0.8,       // relative jitter on antenna readings
  laneBias: 0.35,        // max per-ant preference for one side of a trail
  scoutShare: 0.22,      // fraction of ants that ignore food trails (explorers)
  explore: 0.025,        // chance per tick to ignore pheromone and explore
  depositStrength: 1.0,  // pheromone dropped per tick at the trail's source
  depositFalloff: 520,   // ticks; strength decays exp(-t/falloff) since leaving nest/food
  depositMaxAge: 2600,   // ants lost longer than this stop laying trail
  lostAfter: 3200,       // forager gives up and heads home after this many ticks
  homeBias: 0.02,        // weak 'path integration': loaded ants drift towards home
  homeSense: 100,        // px; inside this radius returning ants smell the nest directly
};

export const PHEROMONE = {
  interval: 4,           // diffuse + evaporate every N ticks
  evaporate: 0.993,      // multiplier applied every interval
  diffuse: 0.10,         // 0..1 blend towards neighbour average every interval
  max: 3,                // per-cell cap
  reinforce: 0.04,       // extra strength added by each passing ant
  threshold: 0.012,      // ants ignore trails weaker than this
};

export const COLONY = {
  initialAnts: 260,
  maxAnts: 1200,
  spawnCost: 6,          // food units delivered per new ant
  releasePerTick: 3,     // initial ants stream out of the nest this fast
};

export const FOOD = {
  initialClusters: 7,
  respawnBelow: 0.5,     // spawn a new cluster when remaining food < 50% of initial
  respawnCheck: 480,     // ticks between respawn checks
  maxPerCell: 12,
};
