#!/usr/bin/env python3
"""Procedurally generate every pixel-art asset used by Ant Colony Sim.

Run from the repo root:   python3 tools/make_assets.py
Outputs (all committed so the game needs no build step):
  assets/ants.png      ant sprite sheet: 32 directions x (3 walk frames x 5 carry states)
  assets/sprites.png   atlas of nest, food, decorations  (+ assets/sprites.json)
  assets/icons.png     UI icon strip (+ assets/icons.json)
  assets/favicon.png   32x32 favicon
Everything is deterministic (fixed seed), so re-running gives identical PNGs.
"""
import json, math, os, random
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "assets")
os.makedirs(OUT, exist_ok=True)
rng = random.Random(1337)

def hx(s, a=255):
    s = s.lstrip("#")
    return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16), a)

BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]
LIGHT = (-0.55, -0.65, 0.52)
_l = math.sqrt(sum(c * c for c in LIGHT)); LIGHT = tuple(c / _l for c in LIGHT)

# ---------------------------------------------------------------- palette
P = {
    "ink": "#1d1420", "ant0": "#2a1a22", "ant1": "#4a2a2e", "ant2": "#6e3c38", "ant3": "#a8644f",
    "berry": ["#6e1830", "#a82a3e", "#d9485a", "#f27a7a", "#ffd6cc"],
    "blue": ["#252a5e", "#3c4a9c", "#5a72cf", "#8fa6ee", "#e3ebff"],
    "seed": ["#7a5418", "#b58226", "#deb046", "#f2d77e", "#fff4cf"],
    "crumb": ["#7d4a22", "#b0743a", "#d8a05e", "#efc78e", "#fff0d6"],
    "dirt": ["#4a2c1c", "#6b4128", "#8a5a3a", "#a8784e", "#c99a68", "#e0bd8a"],
    "rock": ["#3b3a44", "#57566a", "#7a7a8c", "#a3a3b0", "#cfd0d4"],
    "leaf": ["#2c5a2e", "#3f7a3a", "#5aa04a", "#8cc860"],
    "aut": ["#7a3a16", "#b85a22", "#e08a32", "#f2b85a"],
    "grass": ["#2f5a2a", "#40782f", "#5c9a3a", "#86bf4e", "#b4dc6c"],
    "cream": "#f4ead2", "shadow": (16, 26, 12, 80),
}

def shaded_blob(w, h, pal, outline=None, spec=True, cx=None, cy=None, rx=None, ry=None, dither=0.7):
    """Dome-shaded ellipse lit from the top-left, quantised to `pal` with Bayer dithering."""
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    px = img.load()
    cx = w / 2 if cx is None else cx; cy = h / 2 if cy is None else cy
    rx = w / 2 if rx is None else rx; ry = h / 2 if ry is None else ry
    n = len(pal); inside = set(); best = (-9, None)
    for y in range(h):
        for x in range(w):
            dx = (x + 0.5 - cx) / rx; dy = (y + 0.5 - cy) / ry
            r2 = dx * dx + dy * dy
            if r2 > 1.0: continue
            nz = math.sqrt(1 - r2)
            l = dx * LIGHT[0] + dy * LIGHT[1] + nz * LIGHT[2]
            v = l * 0.5 + 0.5 + ((BAYER[y % 4][x % 4] + 0.5) / 16 - 0.5) * dither / n
            idx = max(0, min(n - 2 if spec else n - 1, int(v * (n - 1 if spec else n))))
            px[x, y] = hx(pal[idx]); inside.add((x, y))
            if l > best[0]: best = (l, (x, y))
    if outline:
        for (x, y) in inside:
            if (x + 1, y) not in inside or (x, y + 1) not in inside:
                px[x, y] = hx(outline)
    if spec and best[1] and len(inside) > 4:
        px[best[1]] = hx(pal[-1])
    return img

def with_shadow(img, off=(1, 1), color=P["shadow"]):
    w, h = img.size
    out = Image.new("RGBA", (w + off[0], h + off[1]), (0, 0, 0, 0))
    a = img.split()[3]
    sh = Image.new("RGBA", img.size, color)
    out.paste(sh, off, a.point(lambda v: 255 if v > 0 else 0))
    out.alpha_composite(img, (0, 0))
    return out

def line(px, x0, y0, x1, y1, col, w, h):
    x0, y0, x1, y1 = int(round(x0)), int(round(y0)), int(round(x1)), int(round(y1))
    dx, dy = abs(x1 - x0), -abs(y1 - y0); sx = 1 if x0 < x1 else -1; sy = 1 if y0 < y1 else -1
    err = dx + dy
    while True:
        if 0 <= x0 < w and 0 <= y0 < h: px[x0, y0] = col
        if x0 == x1 and y0 == y1: break
        e2 = 2 * err
        if e2 >= dy: err += dy; x0 += sx
        if e2 <= dx: err += dx; y0 += sy

# ---------------------------------------------------------------- ants
ANT_SIZE = 15
ANT_DIRS = 32
ANT_FRAMES = 3
CARRY = [None, "berry", "blue", "seed", "crumb"]

def ant_frame(angle, frame, carry):
    S = ANT_SIZE; c = S / 2
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0)); px = img.load()
    ca, sa = math.cos(angle), math.sin(angle)
    def to_screen(lx, ly):
        return (c + lx * ca - ly * sa - 0.5, c + lx * sa + ly * ca - 0.5)
    parts = [  # name, cx, cy, rx, ry
        ("gaster", -2.6, 0.0, 2.35, 1.75),
        ("petiole", -0.55, 0.0, 0.7, 0.55),
        ("thorax", 0.75, 0.0, 1.35, 0.85),
        ("head", 2.85, 0.0, 1.25, 1.2),
    ]
    part = {}
    for y in range(S):
        for x in range(S):
            hits = {}
            for sy in range(4):
                for sx in range(4):
                    X = x + (sx + 0.5) / 4 - c; Y = y + (sy + 0.5) / 4 - c
                    lx = X * ca + Y * sa; ly = -X * sa + Y * ca
                    for name, pcx, pcy, rx, ry in parts:
                        if ((lx - pcx) / rx) ** 2 + ((ly - pcy) / ry) ** 2 <= 1:
                            hits[name] = hits.get(name, 0) + 1
            if hits:
                name, cnt = max(hits.items(), key=lambda kv: (kv[1], kv[0] == "head"))
                if sum(hits.values()) >= 7:
                    part[(x, y)] = name
    # legs (tripod gait) & antennae, drawn first so the body sits on top
    swing = [0.9, 0.0, -0.9][frame]
    legs = [  # hip(x,y), foot(x,y), group
        ((1.2, 0.5), (3.9, 3.6), 0), ((0.7, 0.6), (0.9, 4.4), 1), ((0.2, 0.5), (-2.7, 4.0), 0),
    ]
    leg_col = hx(P["ant0"])
    for side in (1, -1):
        for (hxp, hyp), (fx, fy), grp in legs:
            g = grp if side == 1 else 1 - grp
            s = swing if g == 0 else -swing
            hip = (hxp, hyp * side); foot = (fx + s, fy * side)
            knee = ((hip[0] + foot[0]) / 2 + (0.8 if fx > 0 else -0.7), (hip[1] + foot[1]) / 2 + 1.0 * side)
            a = to_screen(*hip); b = to_screen(*knee); d = to_screen(*foot)
            line(px, a[0], a[1], b[0], b[1], leg_col, S, S)
            line(px, b[0], b[1], d[0], d[1], hx(P["ant1"]), S, S)
    wig = [0.25, 0.0, -0.25][frame]
    for side in (1, -1):
        a = to_screen(3.6, 0.55 * side); b = to_screen(4.7, (1.6 + wig * side) * side); d = to_screen(6.0, (1.3 - wig) * side)
        line(px, a[0], a[1], b[0], b[1], leg_col, S, S)
        line(px, b[0], b[1], d[0], d[1], leg_col, S, S)
    base = {"gaster": hx(P["ant1"]), "petiole": hx(P["ant0"]), "thorax": hx(P["ant2"]), "head": hx(P["ant1"])}
    for (x, y), name in part.items():
        col = base[name]
        if part.get((x + 1, y)) is None and part.get((x, y + 1)) is None:
            col = hx(P["ant0"])
        elif name != "petiole" and part.get((x - 1, y - 1)) != name and (part.get((x - 1, y)) != name or part.get((x, y - 1)) != name):
            col = hx(P["ant2"]) if name != "thorax" else hx(P["ant3"])
        px[x, y] = col
    # a specular glint on the gaster & head
    for name, (lx, ly) in (("gaster", (-3.1, -0.7)), ("head", (2.6, -0.5))):
        sx_, sy_ = to_screen(lx, ly); k = (int(round(sx_)), int(round(sy_)))
        if part.get(k) == name: px[k] = hx(P["ant3"])
    if carry:
        pal = P[carry]
        fx, fy = to_screen(4.9, 0.0)
        food = shaded_blob(4, 4, pal, outline=pal[0])
        img.alpha_composite(food, (int(round(fx - 1.5)), int(round(fy - 1.5))))
    # soft drop shadow from body (not legs)
    sh = Image.new("RGBA", (S, S), (0, 0, 0, 0)); spx = sh.load()
    for (x, y) in part:
        if 0 <= x + 1 < S and 0 <= y + 1 < S: spx[x + 1, y + 1] = P["shadow"]
    sh.alpha_composite(img)
    return sh

def make_ants():
    sheet = Image.new("RGBA", (ANT_SIZE * ANT_FRAMES * len(CARRY), ANT_SIZE * ANT_DIRS), (0, 0, 0, 0))
    for d in range(ANT_DIRS):
        ang = d / ANT_DIRS * math.tau
        for ci, carry in enumerate(CARRY):
            for f in range(ANT_FRAMES):
                sheet.alpha_composite(ant_frame(ang, f, carry), ((ci * ANT_FRAMES + f) * ANT_SIZE, d * ANT_SIZE))
    sheet.save(os.path.join(OUT, "ants.png"))
    return sheet

# ---------------------------------------------------------------- sprite atlas
def nest_sprite():
    W, H = 64, 50
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0)); px = img.load()
    cx, cy, rx, ry = 31, 25, 27, 20
    # cast shadow
    for y in range(H):
        for x in range(W):
            dx = (x + 0.5 - cx - 3) / (rx + 1); dy = (y + 0.5 - cy - 3) / (ry + 1)
            if dx * dx + dy * dy <= 1: px[x, y] = (16, 26, 12, 70)
    pal = P["dirt"]; n = len(pal)
    for y in range(H):
        for x in range(W):
            dx = (x + 0.5 - cx) / rx; dy = (y + 0.5 - cy) / ry
            r2 = dx * dx + dy * dy
            # wobbly, grainy edge
            wob = 0.06 * math.sin(math.atan2(dy, dx) * 7) + 0.04 * math.sin(math.atan2(dy, dx) * 13 + 1)
            if r2 > 1 + wob: continue
            def hf(ux, uy):
                q = ux * ux + uy * uy
                return 0.75 * max(0.0, 1 - q) ** 0.8 - 0.35 * math.exp(-q * 28)
            e = 0.02
            gx = (hf(dx + e, dy) - hf(dx - e, dy)) / (2 * e) * 0.9
            gy = (hf(dx, dy + e) - hf(dx, dy - e)) / (2 * e) * 0.9
            nl = math.sqrt(gx * gx + gy * gy + 1)
            l = (-gx * LIGHT[0] - gy * LIGHT[1] + LIGHT[2]) / nl
            v = (l - 0.15) * 1.25 + ((BAYER[y % 4][x % 4] + 0.5) / 16 - 0.5) * 0.3
            v += rng.uniform(-0.06, 0.06)
            idx = max(0, min(n - 1, int(v * n)))
            px[x, y] = hx(pal[idx])
    # entrance hole
    for y in range(H):
        for x in range(W):
            dx = (x + 0.5 - cx) / 5.5; dy = (y + 0.5 - cy) / 4.2
            r2 = dx * dx + dy * dy
            if r2 <= 1:
                px[x, y] = hx("#1a0f0c") if dy < 0.35 else hx("#2e1a12")
            elif r2 <= 1.6 and dy > 0.1:
                px[x, y] = hx(pal[-1])
            elif r2 <= 1.6 and dy <= 0.1:
                px[x, y] = hx(pal[1])
    # scattered soil grains
    for _ in range(70):
        a = rng.uniform(0, math.tau); r = rng.uniform(0.25, 0.95)
        x = int(cx + math.cos(a) * rx * r); y = int(cy + math.sin(a) * ry * r)
        if 0 <= x < W and 0 <= y < H and px[x, y][3] == 255:
            px[x, y] = hx(rng.choice([pal[4], pal[5], pal[1]]))
    return img

def flower(petal, center="#f2c84b", size=7):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0)); px = img.load(); c = size // 2
    pc = hx(petal); pd = tuple(int(v * 0.78) for v in pc[:3]) + (255,)
    for dx, dy in ((0, -2), (2, 0), (0, 2), (-2, 0), (0, -1), (1, 0), (0, 1), (-1, 0), (-1, -1), (1, -1), (-1, 1), (1, 1)):
        px[c + dx, c + dy] = pc
    for dx, dy in ((1, 1), (0, 2), (2, 0), (1, 2), (2, 1)):
        if 0 <= c + dx < size and 0 <= c + dy < size and px[c + dx, c + dy][3]: px[c + dx, c + dy] = pd
    px[c, c] = hx(center)
    return with_shadow(img)

def tuft(pal, w=9, h=7, blades=5):
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0)); px = img.load()
    for i in range(blades):
        bx = 1 + (i * (w - 2)) // max(1, blades - 1)
        lean = (i - blades / 2) * 0.5
        hgt = rng.randint(h - 3, h - 1)
        for k in range(hgt):
            x = int(round(bx + lean * k / hgt)); y = h - 1 - k
            if 0 <= x < w: px[x, y] = hx(pal[min(len(pal) - 1, 1 + k * (len(pal) - 1) // hgt)])
    return img

def leaf(pal, ang, L=13, Wd=6):
    S = L + 3
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0)); px = img.load(); c = S / 2
    ca, sa = math.cos(ang), math.sin(ang)
    for y in range(S):
        for x in range(S):
            X = x + 0.5 - c; Y = y + 0.5 - c
            lx = X * ca + Y * sa; ly = -X * sa + Y * ca
            t = lx / (L / 2)
            if abs(t) > 1: continue
            half = (Wd / 2) * math.sqrt(max(0, 1 - t * t)) * (1.0 - 0.25 * t)
            if abs(ly) <= half:
                shade = 2 if ly < 0 else 1
                if abs(ly) < 0.55: shade = 3
                if abs(ly) > half - 0.8: shade = 0
                px[x, y] = hx(pal[shade])
    # stem
    sx, sy = c - ca * (L / 2 + 1), c - sa * (L / 2 + 1)
    if 0 <= int(sx) < S and 0 <= int(sy) < S: px[int(sx), int(sy)] = hx(pal[0])
    return with_shadow(img)

def mushroom():
    img = Image.new("RGBA", (9, 9), (0, 0, 0, 0))
    stem = shaded_blob(3, 4, ["#bfae95", "#e6d8bf", "#fff6e6"], spec=False)
    img.alpha_composite(stem, (3, 5))
    cap = shaded_blob(9, 6, ["#6e1d1d", "#a83232", "#d24b3c", "#f07a5a", "#ffd0b0"], outline="#5a1414")
    cpx = cap.load()
    for (x, y) in ((2, 2), (5, 1), (6, 3), (3, 4)):
        if cpx[x, y][3]: cpx[x, y] = hx("#fff4e6")
    img.alpha_composite(cap, (0, 0))
    return with_shadow(img)

def twig(length=15):
    img = Image.new("RGBA", (length, 6), (0, 0, 0, 0)); px = img.load()
    y = 3.0
    for x in range(length):
        y += rng.uniform(-0.35, 0.35); yy = int(round(min(4, max(1, y))))
        px[x, yy] = hx("#6b4a2e"); px[x, yy - 1] = hx("#9a7046")
    bx = length // 2
    px[bx + 1, 1] = hx("#6b4a2e"); px[bx + 2, 0] = hx("#6b4a2e")
    return with_shadow(img)

def food_sprites():
    out = {}
    for kind in ("berry", "blue", "seed", "crumb"):
        pal = P[kind]
        for lvl, sz in enumerate((3, 4, 5)):
            for v in range(3):
                if kind == "seed":
                    img = shaded_blob(sz, max(2, sz - 1 - (v % 2)), pal, outline=pal[0])
                elif kind == "crumb":
                    img = shaded_blob(sz, sz, pal, outline=pal[0], dither=1.4)
                    p = img.load()
                    for _ in range(sz // 2):
                        x, y = rng.randrange(sz), rng.randrange(sz)
                        if p[x, y][3]: p[x, y] = (0, 0, 0, 0)
                else:
                    img = shaded_blob(sz, sz, pal, outline=pal[0])
                    if kind == "berry" and sz >= 4:
                        img.load()[sz // 2, 0] = hx("#3f7a3a")
                out[f"food_{kind}_{lvl}_{v}"] = with_shadow(img)
    return out

def pebble(w, h):
    return with_shadow(shaded_blob(w, h, P["rock"], outline=P["rock"][0]))

def make_atlas():
    sprites = {"nest": nest_sprite()}
    sprites.update(food_sprites())
    for i, col in enumerate(["#f7f1e3", "#f39ac0", "#a98be0", "#f5d34a", "#7fc6f0", "#ff9a5c"]):
        sprites[f"flower_{i}"] = flower(col, center="#f2c84b" if i != 3 else "#c0602a")
    for i in range(4):
        sprites[f"tuft_{i}"] = tuft(P["grass"], 9 + (i % 2) * 2, 6 + i % 3, 4 + i % 3)
    for i in range(6):
        pal = P["leaf"] if i < 3 else P["aut"]
        sprites[f"leaf_{i}"] = leaf(pal, rng.uniform(0, math.tau), L=rng.randint(10, 15), Wd=rng.randint(5, 7))
    for i, (w, h) in enumerate(((3, 3), (4, 3), (5, 4), (6, 5), (4, 4), (7, 5))):
        sprites[f"pebble_{i}"] = pebble(w, h)
    sprites["mushroom_0"] = mushroom()
    sprites["twig_0"] = twig(15); sprites["twig_1"] = twig(11)
    # clover
    clov = Image.new("RGBA", (7, 7), (0, 0, 0, 0))
    for (ox, oy) in ((1, 0), (3, 2), (0, 3)):
        clov.alpha_composite(shaded_blob(3, 3, P["leaf"][1:], spec=False), (ox + 1, oy + 1))
    sprites["clover_0"] = with_shadow(clov)
    # shelf-pack
    names = sorted(sprites, key=lambda k: -sprites[k].size[1])
    W = 256; x = y = rowh = 0; rects = {}
    for k in names:
        w, h = sprites[k].size
        if x + w > W: x = 0; y += rowh + 1; rowh = 0
        rects[k] = [x, y, w, h]; x += w + 1; rowh = max(rowh, h)
    atlas = Image.new("RGBA", (W, y + rowh), (0, 0, 0, 0))
    for k, (x, y, w, h) in rects.items(): atlas.alpha_composite(sprites[k], (x, y))
    atlas.save(os.path.join(OUT, "sprites.png"))
    with open(os.path.join(OUT, "sprites.json"), "w") as f:
        json.dump(rects, f, indent=0, sort_keys=True)
    return atlas

# ---------------------------------------------------------------- UI icons (12x12 ascii art)
ICONS = {
    "play": ["............", "..#.........", "..##........", "..#o#.......", "..#oo#......", "..#ooo#.....", "..#ooo#.....", "..#oo#......", "..#o#.......", "..##........", "..#.........", "............"],
    "pause": ["............", "..###..###..", "..#o#..#o#..", "..#o#..#o#..", "..#o#..#o#..", "..#o#..#o#..", "..#o#..#o#..", "..#o#..#o#..", "..#o#..#o#..", "..#o#..#o#..", "..###..###..", "............"],
    "speed": ["............", "............", ".#....#.....", ".##...##....", ".#o#..#o#...", ".#oo#.#oo#..", ".#oo#.#oo#..", ".#o#..#o#...", ".##...##....", ".#....#.....", "............", "............"],
    "eye": ["............", "............", "....####....", "..##oooo##..", ".#oo#@@#oo#.", "#ooo#@@#ooo#", ".#oo#@@#oo#.", "..##oooo##..", "....####....", "............", "............", "............"],
    "food": ["............", ".....g......", "....g.......", "...###......", "..#rrr#.....", ".#rrwrr#....", ".#rrrrr#....", ".#rrrrr#.##.", "..#rrr#.#rr#", "...###..#rr#", "........#rr#", ".........##."],
    "wall": ["............", "............", "....####....", "...#oooo#...", "..#oowooo#..", "..#ooooo@#..", ".#oooo@@@@#.", ".#ooo@@@@@#.", ".#oo@@@@@@#.", "..########..", "............", "............"],
    "erase": ["............", "......###...", ".....#ooo#..", "....#ooooo#.", "...#ooooo#..", "..#rrooo#...", ".#rrrro#....", ".#rrrr#.....", "..#rr#......", "...##.......", "...#######..", "............"],
    "hand": ["............", ".....#......", "...#.#o#....", "..#o##o#.#..", "..#o#o#o#o#.", "..#o#o#o#o#.", "#.#ooooooo#.", "#o#ooooooo#.", ".#oooooooo#.", "..#oooooo#..", "...#ooooo#..", "....#####..."],
    "dice": ["............", ".##########.", ".#oooooooo#.", ".#o@oooo@o#.", ".#oooooooo#.", ".#oooo@ooo#.", ".#oooooooo#.", ".#o@oooo@o#.", ".#oooooooo#.", ".##########.", "............", "............"],
    "plus": ["............", "............", "....####....", "....#oo#....", ".####oo####.", ".#oooooooo#.", ".#oooooooo#.", ".####oo####.", "....#oo#....", "....####....", "............", "............"],
    "minus": ["............", "............", "............", "............", ".##########.", ".#oooooooo#.", ".#oooooooo#.", ".##########.", "............", "............", "............", "............"],
    "fit": ["............", ".####..####.", ".#oo#..#oo#.", ".#o#....#o#.", ".##......##.", "............", "............", ".##......##.", ".#o#....#o#.", ".#oo#..#oo#.", ".####..####.", "............"],
    "help": ["............", "...######...", "..#oooooo#..", "..#o####o#..", "..###..#o#..", ".....##o#...", "....#oo#....", "....#o#.....", "....###.....", "....#o#.....", "....###.....", "............"],
    "ant": ["............", ".#.......#..", "..#.....#...", "...#.#.#....", "..##@@@##...", ".#.#@@@#.#..", "...#@o@#....", "..##@@@##...", ".#.#@@@#.#..", "...#@@@#....", "....###.....", "............"],
    "map": ["............", ".#########..", ".#oo#oo#o#..", ".#o#oo#oo#..", ".#oo#o@#o#..", ".#o#oo#oo#..", ".#oo#oo#o#..", ".#########..", "............", "............", "............", "............"],
    "sound": ["............", "............", ".....#......", "....##......", ".###o#......", ".#ooo#......", ".#ooo#......", ".###o#......", "....##......", ".....#......", "............", "............"],
}
ICON_COL = {"#": "#1d1420", "o": "#f4ead2", "@": "#c99a68", "r": "#d9485a", "w": "#ffd6cc", "g": "#5aa04a"}

def make_icons():
    names = list(ICONS); S = 12
    img = Image.new("RGBA", (S * len(names), S), (0, 0, 0, 0)); px = img.load(); idx = {}
    for i, k in enumerate(names):
        rows = ICONS[k]; assert len(rows) == 12 and all(len(r) == 12 for r in rows), k
        for y, row in enumerate(rows):
            for x, ch in enumerate(row):
                if ch in ICON_COL: px[i * S + x, y] = hx(ICON_COL[ch])
        idx[k] = i * S
    img.save(os.path.join(OUT, "icons.png"))
    with open(os.path.join(OUT, "icons.json"), "w") as f: json.dump({"size": S, "x": idx}, f)
    # favicon: the ant icon 2x on a leaf-green tile
    fav = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    tile = shaded_blob(30, 30, P["grass"], spec=False, dither=0.5); fav.alpha_composite(tile, (1, 1))
    a = ant_frame(-math.pi / 2, 1, "berry").resize((30, 30), Image.NEAREST); fav.alpha_composite(a, (1, 1))
    fav.save(os.path.join(OUT, "favicon.png"))
    # title ant: outlined in cream so it reads on the dark title backdrop
    a = ant_frame(-math.pi / 4, 1, "berry"); S = ANT_SIZE + 2
    src = Image.new("RGBA", (S, S), (0, 0, 0, 0)); src.alpha_composite(a, (1, 1))
    sp = src.load(); out = Image.new("RGBA", (S, S), (0, 0, 0, 0)); op = out.load()
    solid = lambda x, y: 0 <= x < S and 0 <= y < S and sp[x, y][3] > 200
    for y in range(S):
        for x in range(S):
            if not solid(x, y) and any(solid(x + dx, y + dy) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                op[x, y] = hx(P["cream"])
    out.alpha_composite(Image.eval(src, lambda v: v) if False else src.point(lambda v: v))
    big = out.resize((S * 8, S * 8), Image.NEAREST)
    big.save(os.path.join(OUT, "title-ant.png"))

if __name__ == "__main__":
    make_ants(); make_atlas(); make_icons()
    print("assets written to", os.path.abspath(OUT))
