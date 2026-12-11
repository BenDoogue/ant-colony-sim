# Ant Colony: a pixel-art pheromone simulation

![Ant Colony demo](docs/demo.gif)

A top-down, pixel-art ant colony that runs in the browser. Ants leave the nest and wander on smooth procedural paths until they stumble on food. Then they carry it home, laying a scent trail that the rest of the colony follows. Highways emerge, food runs out, trails fade and the colony moves on. Everything is procedurally generated from a seed: the meadow, the rocks, the food, and the pixel-art sprites themselves.

No build step and no dependencies at runtime: plain HTML5 Canvas and vanilla JavaScript ES modules.

| Around the nest | Close-up on a trail |
|---|---|
| ![Nest](docs/screenshot-nest.png) | ![Close-up](docs/screenshot-closeup.png) |

| Whole map (zoomed out) | Pheromone overlay off |
|---|---|
| ![Whole map](docs/screenshot-whole-map.png) | ![No overlay](docs/screenshot-no-overlay.png) |

## Features

- **Emergent foraging.** Several hundred to 1,200 ants, each a tiny state machine with three "antennae" that sense two pheromone fields.
- **Procedural movement.** A smoothed random walk (damped angular velocity), individual pace and lane preferences, noisy sensors and scout ants, so no two paths look alike.
- **Living trails.** Pheromones evaporate and diffuse every few ticks, so unused routes fade and busy ones stay bright.
- **Procedural world.** A large seeded map (2048×1344) with dithered grass and dirt, dome-shaded mossy rocks with cast shadows, flowers, leaves, twigs, mushrooms and pebbles. Food comes as berries, blueberries, seeds and crumbs, and new food appears when supplies run low.
- **Colony growth.** Every 6 pieces of food delivered hatches a new ant, up to 1,200.
- **Camera.** Drag, WASD or arrow keys to pan. Scroll wheel, +/- or pinch to zoom toward the cursor, from the whole map up to 8×. Zoom changes animate smoothly and pixels stay crisp. Click or drag the minimap to jump.
- **Sandbox tools.** Drop food, paint rocks to block routes and watch the ants re-route, or erase.
- **Presentation.** A title screen, pixel-styled HUD, live stats, a pheromone view toggle (both / food / home / off), drifting cloud shadows, a vignette, a help panel and a mobile layout.
- **Shareable maps.** The `?seed=` URL parameter reproduces a map. The **N** key rolls a new one and updates the URL.

## Run it

Any static file server works:

```bash
git clone https://github.com/BenDoogue/ant-colony-sim.git
cd ant-colony-sim
python3 -m http.server 8000
# open http://localhost:8000
```

Opening `index.html` straight from disk won't work, because browsers block ES modules on `file://` URLs. It is ready for GitHub Pages as is.

Optional URL parameters: `?seed=meadow`, `&autostart=1` (skip the title), `&ants=800` (starting ants), `&speed=4`.

## Controls

| Input | Action |
|---|---|
| Drag / WASD / arrows (Shift = faster) | Pan |
| Wheel / `+` `-` / pinch | Zoom (toward the cursor) |
| `0` · `C` | Whole map · fly to the nest |
| `Space` · `1`-`4` | Pause · speed 1×/2×/4×/8× |
| `P` | Pheromone view: both → food → home → off |
| `F` · `R` · `E` · `V` | Food tool · rock tool · eraser · pan tool |
| `[` `]` | Brush size |
| Right-drag / Shift+drag | Pan while a tool is selected |
| `M` · `N` · `H` | Minimap · new map · help |

## How it works

The world is stored as flat typed-array grids at 4 px per cell: rock, food, and two `Float32Array` pheromone layers.

1. **Foraging.** Ants leave the nest in random directions. Their heading follows a damped random walk: `turn = turn * 0.9 + noise` and `angle += turn`. That gives long, gently curving, procedural paths. Every tick they lay **home** pheromone with strength `exp(-t / 520)`, where `t` is the number of ticks since they left the nest. Fresher scent is therefore stronger, and the field's gradient points back home.
2. **Sensing.** Each ant samples the grid at three points ahead of it (left, centre and right, at ±0.55 rad and 9 px) and turns toward the strongest reading. Readings are jittered, and each ant leans slightly toward one side, so trails become lanes rather than single files. About 22% of ants are scouts that ignore food trails and keep exploring.
3. **Finding food.** When food is under an antenna, the ant heads straight for it, takes one unit and turns around.
4. **Returning.** Loaded ants follow the **home** field and lay **food** pheromone, again strongest near the source. A weak homing bias stands in for real ants' path integration. Near the nest they smell it directly and drop the food.
5. **Recruitment.** Outgoing ants follow the **food** field up its gradient to the food. More traffic keeps a trail fresh, while evaporation (×0.993 every 4 ticks) and diffusion let abandoned trails fade.
6. **Deposits use max-blending** (`max(cell, s) + 4% * s`) rather than plain addition. Pure accumulation saturates busy trails and erases the direction information.
7. **Getting lost.** Foragers out too long give up and head home. Rocks are avoided with short whisker probes, with a deflection fallback.

The simulation (`src/sim.js`, `world.js`, `colony.js`, `pheromone.js`) has no DOM dependencies, is deterministic per seed, and runs at about 0.5 ms per tick for 500 ants. Rendering uses cached canvases for terrain and food, updated by dirty rectangles. Pheromones are a grid-sized image upscaled with smoothing, which gives a soft glow over crisp pixel art. At high zoom ants are sprites; zoomed out they become pixel dots.

### Project layout

```
index.html, style.css      page, HUD, title screen
src/
  main.js        app wiring + game loop (fixed 60 ticks/s × speed)
  config.js      all tunable constants
  rng.js         seeded PRNG, hashing, value noise / fBm
  world.js       map generation, rocks, food, editing, reachability
  pheromone.js   two pheromone layers: deposit, evaporate, diffuse
  colony.js      the ants (structure-of-arrays), steering + state machine
  sim.js         ties it together, food respawn, events
  terrain.js     procedural pixel-art ground + shaded rocks (pure RGBA)
  renderer.js    canvas drawing, layers, particles, clouds, vignette
  camera.js      pan / zoom / fly-to with clamping
  input.js       mouse, touch, wheel, keyboard
  minimap.js, ui.js
assets/          generated sprite sheets + atlas JSON, fonts (OFL)
tools/
  make_assets.py     generates every PNG in assets/ (Pillow, deterministic)
  capture-docs.mjs   regenerates docs/ screenshots + GIF
  headless-run.mjs   run the sim in Node and dump a debug image
tests/
  unit/          node:test (sim logic, pheromones, camera)
  e2e/           headless Chrome via playwright-core
```

## Assets

All pixel art is generated by [`tools/make_assets.py`](tools/make_assets.py) with Pillow, using a fixed seed, so it is reproducible.

- **Ants:** 32 directions × 3 walk frames × 5 carry states, rendered from shapes with a tripod gait, top-left lighting and drop shadows.
- **Anthill:** a dome-shaded mound.
- **Food:** berries, blueberries, seeds and crumbs, each at 3 sizes and 3 variants.
- **Decorations:** flowers, grass tufts, leaves, pebbles, twigs, a mushroom and clover.
- **UI:** an icon strip and a favicon.

Fonts: [Silkscreen](https://github.com/googlefonts/silkscreen) and [Pixelify Sans](https://github.com/eifetx/Pixelify-Sans), both under the SIL OFL 1.1.

```bash
python3 tools/make_assets.py        # regenerate assets/
```

## Tests

```bash
npm install          # dev-only: playwright-core
npm test             # unit tests (Node 18+)
npm run e2e          # end-to-end in headless Chrome (set CHROME=/path/to/chrome if needed)
```

- **Unit tests** check:
  - deterministic RNG and world generation
  - sealed borders, and food that is always reachable
  - food bookkeeping and editing
  - pheromone decay and diffusion, with rocks never holding scent
  - ants finding and delivering food with a fixed seed, and deliveries rising once trails form
  - ants never standing inside rock
  - colony growth and its cap
  - camera zoom bounds, cursor-anchored zoom, zoom steps and pan clamping
- **End-to-end tests** cover:
  - boot with no console errors, the title screen, and a detailed canvas render
  - real-time ticking and food delivery
  - FPS, keyboard and wheel zoom, the fit-to-map button, and drag and keyboard panning
  - the food, rock and eraser tools
  - pause, the pheromone toggle, the help panel, new map, and the mobile viewport

## License

MIT. See [LICENSE](LICENSE).
