#!/usr/bin/env python3
"""
Generates appData/templates/overscan-showcase: a small Uncapped-profile
project that shows off what Overscan can do beyond Game Boy limits
(full colour art, big sprites, lots of actors, large scenes).

All art is drawn procedurally here so the template is reproducible:

    python3 src/scripts/generateOverscanShowcase.py

Requires Pillow.
"""
import json
import math
import os
import random
import shutil
import uuid
from PIL import Image, ImageDraw

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "appData", "templates", "overscan-showcase")
GB = os.path.join(ROOT, "appData", "templates", "gbs2")

rng = random.Random(20261206)


def uid(name):
    """Stable ids so regenerating doesn't churn the template"""
    return str(uuid.uuid5(uuid.NAMESPACE_URL, "overscan-showcase/" + name))


def hexrgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i : i + 2], 16) for i in (0, 2, 4))


def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def write_json(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        json.dump(data, f, indent=2)


def compress(arr):
    """GB Studio's run length encoding for tile data"""
    out, last, count = "", -1, 0
    for v in arr:
        if v != last:
            if count == 1:
                out += "!"
            elif count > 0:
                out += format(count, "x") + "+"
            count = 0
            last = v
            out += format(v % 256, "02x")
        count += 1
    if count == 1:
        out += "!"
    elif count > 0:
        out += format(count, "x") + "+"
    return out


def ev(command, args=None, children=None, key=None):
    e = {"id": uid(f"ev/{key or command}/{rng.random()}"), "command": command, "args": args or {}}
    if children:
        e["children"] = children
    return e


def text(*pages):
    return ev("EVENT_TEXT", {"text": list(pages), "avatarId": ""})


def num(v):
    return {"type": "number", "value": v}


# ---------------------------------------------------------------------------
# Art helpers
# ---------------------------------------------------------------------------


def dither_gradient(img, box, top, bottom, steps=10):
    x0, y0, x1, y1 = box
    top, bottom = hexrgb(top), hexrgb(bottom)
    px = img.load()
    bayer = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]
    for y in range(y0, y1):
        t = (y - y0) / max(1, (y1 - y0 - 1))
        band = t * (steps - 1)
        lo = int(band)
        frac = band - lo
        c0 = lerp(top, bottom, lo / (steps - 1))
        c1 = lerp(top, bottom, min(steps - 1, lo + 1) / (steps - 1))
        for x in range(x0, x1):
            px[x, y] = c1 if frac * 16 > bayer[y % 4][x % 4] else c0


def blob(draw, cx, cy, r, color):
    draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=color)


def tree(img, draw, x, y, scale=1.0):
    """Round tree with trunk base at (x, y)"""
    trunk = hexrgb("#6d4428")
    trunk_dark = hexrgb("#4a2c1a")
    draw.rectangle([x - 4, y - 18, x + 3, y], fill=trunk)
    draw.rectangle([x - 4, y - 18, x - 2, y], fill=trunk_dark)
    draw.ellipse([x - 13, y - 2, x + 13, y + 3], fill=hexrgb("#2f6b3a"))
    r = int(18 * scale)
    cy = y - 18 - r + 6
    blob(draw, x, cy + 3, r, hexrgb("#24573a"))
    blob(draw, x - 2, cy, r - 2, hexrgb("#2f7a3f"))
    blob(draw, x - 5, cy - 4, r - 7, hexrgb("#45a04c"))
    blob(draw, x - 8, cy - 8, r - 13, hexrgb("#7fd35f"))
    # leaf speckles
    px = img.load()
    for _ in range(int(40 * scale)):
        a = rng.random() * math.tau
        d = rng.random() * (r - 3)
        sx, sy = int(x + math.cos(a) * d), int(cy + math.sin(a) * d)
        if 0 <= sx < img.width and 0 <= sy < img.height:
            px[sx, sy] = hexrgb(rng.choice(["#9be36b", "#2f7a3f", "#1d4a30"]))


# ---------------------------------------------------------------------------
# Meadow background (512 x 288 = 64 x 36 tiles)
# ---------------------------------------------------------------------------

MW, MH = 64, 36
meadow = Image.new("RGB", (MW * 8, MH * 8))
d = ImageDraw.Draw(meadow)
dither_gradient(meadow, (0, 0, MW * 8, 104), "#1b1f4b", "#ffb38a", steps=12)
# Sun with glow
for r, c in [(34, "#ffc59a"), (27, "#ffd9a8"), (20, "#fff1c4"), (15, "#fffbe8")]:
    blob(d, 392, 72, r, hexrgb(c))
# Stars in the upper sky
for _ in range(60):
    x, y = rng.randrange(0, MW * 8), rng.randrange(0, 40)
    meadow.putpixel((x, y), hexrgb(rng.choice(["#ffffff", "#c9d6ff", "#ffe9a8"])))
# Clouds
for cx, cy, w in [(80, 40, 60), (210, 56, 44), (300, 30, 70), (470, 48, 50)]:
    for i in range(6):
        ox = cx - w // 2 + i * w // 6 + rng.randint(-3, 3)
        oy = cy + rng.randint(-4, 3)
        blob(d, ox, oy, rng.randint(7, 11), hexrgb("#ffd7c2"))
    d.rectangle([cx - w // 2, cy + 2, cx + w // 2, cy + 6], fill=hexrgb("#f7b9a6"))
# Far mountains
pts = [(0, 104)]
x = 0
while x <= MW * 8:
    pts.append((x, 104 - rng.randint(18, 48)))
    x += rng.randint(28, 46)
pts += [(MW * 8, 104)]
d.polygon(pts, fill=hexrgb("#6b5b95"))
for (ax, ay), (bx, by) in zip(pts[1:-2], pts[2:-1]):
    if ay < by:
        d.line([(ax, ay), (ax + 6, ay + 10)], fill=hexrgb("#9a8ccf"), width=2)
# Near hills
pts = [(0, 108)]
for x in range(0, MW * 8 + 1, 16):
    pts.append((x, 100 - int(10 * math.sin(x / 50.0) + 6 * math.sin(x / 23.0))))
pts += [(MW * 8, 108)]
d.polygon(pts, fill=hexrgb("#3e7a5e"))

# Grass field
greens = [hexrgb(c) for c in ["#4a9c4f", "#52a956", "#5db85d", "#4f9f50"]]
px = meadow.load()
for y in range(104, MH * 8):
    for x in range(MW * 8):
        n = (x * 7 + y * 13 + (x * y) % 5) % 4
        px[x, y] = greens[(n + rng.randint(0, 1)) % 4]
# Grass tufts
for _ in range(500):
    x, y = rng.randrange(0, MW * 8 - 3), rng.randrange(110, MH * 8 - 2)
    c = hexrgb(rng.choice(["#3b8a42", "#78cf68"]))
    px[x, y] = c
    px[x + 2, y] = c
    px[x + 1, y - 1] = c

# Dirt path from cottage door down and to the east
path_color = hexrgb("#c9995a")
path_edge = hexrgb("#a8773f")
path_pts = [(128, 162), (130, 190), (150, 214), (210, 226), (280, 224), (330, 240), (360, 288)]
for (ax, ay), (bx, by) in zip(path_pts, path_pts[1:]):
    steps = int(max(abs(bx - ax), abs(by - ay)))
    for i in range(steps + 1):
        t = i / max(1, steps)
        cx, cy = ax + (bx - ax) * t, ay + (by - ay) * t
        blob(d, int(cx), int(cy), 10, path_edge)
for (ax, ay), (bx, by) in zip(path_pts, path_pts[1:]):
    steps = int(max(abs(bx - ax), abs(by - ay)))
    for i in range(steps + 1):
        t = i / max(1, steps)
        cx, cy = ax + (bx - ax) * t, ay + (by - ay) * t
        blob(d, int(cx), int(cy), 8, path_color)
for _ in range(120):
    x, y = rng.randrange(100, 380), rng.randrange(160, 288)
    if px[x, y] == path_color:
        px[x, y] = hexrgb(rng.choice(["#b8864a", "#ddb173"]))

# Lake (bottom right)
LAKE = (336, 168, 504, 276)
d.ellipse([LAKE[0] - 6, LAKE[1] - 6, LAKE[2] + 6, LAKE[3] + 6], fill=hexrgb("#e8d49a"))
d.ellipse(LAKE, fill=hexrgb("#2e6fb5"))
d.ellipse([LAKE[0] + 10, LAKE[1] + 8, LAKE[2] - 10, LAKE[3] - 8], fill=hexrgb("#3b86cf"))
d.ellipse([LAKE[0] + 34, LAKE[1] + 22, LAKE[2] - 34, LAKE[3] - 26], fill=hexrgb("#4a9be0"))
for _ in range(40):
    x = rng.randrange(LAKE[0] + 20, LAKE[2] - 30)
    y = rng.randrange(LAKE[1] + 12, LAKE[3] - 12)
    if px[x, y] in (hexrgb("#3b86cf"), hexrgb("#4a9be0")):
        d.line([(x, y), (x + rng.randint(3, 9), y)], fill=hexrgb("#bfe6ff"))
# Lily pads
for lx, ly in [(380, 200), (440, 236), (460, 196)]:
    blob(d, lx, ly, 5, hexrgb("#3f9a4a"))
    d.line([(lx, ly), (lx + 5, ly - 1)], fill=hexrgb("#3b86cf"))
    px[lx - 1, ly - 2] = hexrgb("#ff8fb1")

# Cottage (x 80..176, y 96..162)
cx0, cy0, cx1, cy1 = 84, 112, 172, 162
d.rectangle([cx0, cy0, cx1, cy1], fill=hexrgb("#f2e2c0"))
for x in range(cx0, cx1 + 1, 22):
    d.rectangle([x, cy0, x + 3, cy1], fill=hexrgb("#7a4a2a"))
d.rectangle([cx0, cy0, cx1, cy0 + 3], fill=hexrgb("#7a4a2a"))
d.rectangle([cx0, cy1 - 2, cx1, cy1], fill=hexrgb("#5e3a22"))
d.polygon([(cx0 - 10, cy0 + 2), (128, 70), (cx1 + 10, cy0 + 2)], fill=hexrgb("#c0453b"))
d.polygon([(128, 70), (cx1 + 10, cy0 + 2), (128, cy0 + 2)], fill=hexrgb("#9c3530"))
for i in range(5):
    y = 80 + i * 7
    d.line([(128 - (y - 70) * 1.15, y), (128 + (y - 70) * 1.15, y)], fill=hexrgb("#e0675a"))
d.rectangle([150, 74, 160, 92], fill=hexrgb("#8a8a94"))
d.rectangle([148, 72, 162, 76], fill=hexrgb("#5c5c66"))
# Door + windows
d.rectangle([120, 134, 136, 162], fill=hexrgb("#6b3d1f"))
d.rectangle([122, 136, 134, 160], fill=hexrgb("#8a5230"))
px[132, 148] = hexrgb("#ffd34d")
for wx in (94, 148):
    d.rectangle([wx, 124, wx + 16, 144], fill=hexrgb("#5e3a22"))
    d.rectangle([wx + 2, 126, wx + 14, 142], fill=hexrgb("#ffe08a"))
    d.line([(wx + 8, 126), (wx + 8, 142)], fill=hexrgb("#5e3a22"))
    d.line([(wx + 2, 134), (wx + 14, 134)], fill=hexrgb("#5e3a22"))
# Flower boxes
for wx in (92, 146):
    d.rectangle([wx, 145, wx + 20, 149], fill=hexrgb("#7a4a2a"))
    for i in range(6):
        px[wx + 2 + i * 3, 144] = hexrgb(rng.choice(["#ff5c8a", "#ffd34d", "#b78cff"]))

# Trees (trunk base positions) -> collision tiles
TREES = [(40, 150), (200, 140), (240, 176), (30, 230), (90, 262), (300, 150), (500, 140), (260, 270)]
for tx, ty in sorted(TREES, key=lambda t: t[1]):
    tree(meadow, d, tx, ty, scale=1.0 + (tx % 3) * 0.1)

# Flowers everywhere
for _ in range(260):
    x, y = rng.randrange(4, MW * 8 - 4), rng.randrange(112, MH * 8 - 3)
    if px[x, y] in greens:
        c = hexrgb(rng.choice(["#ff5c8a", "#ffd34d", "#ffffff", "#b78cff", "#ff9e4a"]))
        px[x, y] = c
        px[x + 1, y] = c
        px[x, y + 1] = hexrgb("#2f6b3a")

# Collisions
SOLID = 0x0F
coll = [0] * (MW * MH)


def solid_rect(x0, y0, x1, y1):
    for ty in range(max(0, y0 // 8), min(MH, (y1 + 7) // 8)):
        for tx in range(max(0, x0 // 8), min(MW, (x1 + 7) // 8)):
            coll[ty * MW + tx] = SOLID


solid_rect(0, 0, MW * 8, 104)  # sky
solid_rect(cx0 - 8, 96, cx1 + 8, cy1 - 1)  # cottage body
# keep the doorway open so the player can step into the door trigger
for door_tx in (15, 16):
    coll[20 * MW + door_tx] = 0
for tx, ty in TREES:
    solid_rect(tx - 8, ty - 8, tx + 8, ty)
# lake
for ty in range(MH):
    for tx in range(MW):
        x, y = tx * 8 + 4, ty * 8 + 4
        ex = (x - (LAKE[0] + LAKE[2]) / 2) / ((LAKE[2] - LAKE[0]) / 2)
        ey = (y - (LAKE[1] + LAKE[3]) / 2) / ((LAKE[3] - LAKE[1]) / 2)
        if ex * ex + ey * ey < 0.95:
            coll[ty * MW + tx] = SOLID
# world edges
for tx in range(MW):
    coll[(MH - 1) * MW + tx] = SOLID
for ty in range(MH):
    coll[ty * MW] = SOLID
    coll[ty * MW + MW - 1] = SOLID

# ---------------------------------------------------------------------------
# Cottage interior (320 x 184 = 40 x 23 tiles)
# ---------------------------------------------------------------------------

IW, IH = 40, 23
inside = Image.new("RGB", (IW * 8, IH * 8), hexrgb("#2a1d2e"))
di = ImageDraw.Draw(inside)
ipx = inside.load()
# Back wall
dither_gradient(inside, (32, 16, 288, 72), "#7d4f6e", "#5a3a52", steps=6)
for x in range(32, 288, 24):
    di.line([(x, 16), (x, 72)], fill=hexrgb("#6a425d"))
# Floor planks
for y in range(72, 168):
    for x in range(32, 288):
        plank = (y - 72) // 8
        shade = ["#a8683c", "#b5743f", "#9c5f36"][(plank + (x + plank * 37) // 48) % 3]
        ipx[x, y] = hexrgb(shade)
    if (y - 72) % 8 == 0:
        di.line([(32, y), (288, y)], fill=hexrgb("#7a4a2a"))
# Rug
di.rectangle([120, 104, 216, 152], fill=hexrgb("#c0453b"))
di.rectangle([124, 108, 212, 148], fill=hexrgb("#e0675a"))
di.rectangle([132, 116, 204, 140], fill=hexrgb("#ffd34d"))
di.rectangle([136, 120, 200, 136], fill=hexrgb("#c0453b"))
# Fireplace
di.rectangle([136, 24, 184, 72], fill=hexrgb("#7a7a86"))
di.rectangle([144, 44, 176, 72], fill=hexrgb("#1a1018"))
di.rectangle([132, 20, 188, 26], fill=hexrgb("#5c5c66"))
# Bookshelf
di.rectangle([48, 24, 96, 72], fill=hexrgb("#5e3a22"))
for sy in (32, 46, 60):
    di.rectangle([52, sy, 92, sy + 10], fill=hexrgb("#3a2414"))
    x = 53
    while x < 90:
        w = rng.randint(2, 4)
        di.rectangle([x, sy + rng.randint(1, 3), x + w - 1, sy + 10],
                     fill=hexrgb(rng.choice(["#29adff", "#ff5c8a", "#ffd34d", "#5db85d", "#b78cff"])))
        x += w + 1
# Bed
di.rectangle([224, 80, 280, 120], fill=hexrgb("#5e3a22"))
di.rectangle([228, 84, 276, 116], fill=hexrgb("#e8f1ff"))
di.rectangle([228, 96, 276, 116], fill=hexrgb("#29adff"))
di.rectangle([232, 86, 248, 94], fill=hexrgb("#ffffff"))
# Window
di.rectangle([216, 28, 256, 56], fill=hexrgb("#5e3a22"))
dither_gradient(inside, (220, 32, 252, 52), "#1b1f4b", "#ffb38a", steps=5)
di.line([(236, 32), (236, 52)], fill=hexrgb("#5e3a22"))
# Table
di.rectangle([64, 112, 104, 136], fill=hexrgb("#7a4a2a"))
di.rectangle([64, 112, 104, 116], fill=hexrgb("#9c5f36"))
di.ellipse([78, 104, 90, 113], fill=hexrgb("#e8f1ff"))
# Outer walls
di.rectangle([24, 8, 296, 15], fill=hexrgb("#3a2434"))
di.rectangle([24, 8, 31, 176], fill=hexrgb("#3a2434"))
di.rectangle([288, 8, 295, 176], fill=hexrgb("#3a2434"))
di.rectangle([24, 168, 296, 176], fill=hexrgb("#3a2434"))
di.rectangle([144, 168, 176, 176], fill=hexrgb("#a8683c"))  # doorway

icoll = [0] * (IW * IH)


def isolid(x0, y0, x1, y1):
    for ty in range(max(0, y0 // 8), min(IH, (y1 + 7) // 8)):
        for tx in range(max(0, x0 // 8), min(IW, (x1 + 7) // 8)):
            icoll[ty * IW + tx] = SOLID


isolid(0, 0, IW * 8, 72)
isolid(0, 0, 32, IH * 8)
isolid(288, 0, IW * 8, IH * 8)
isolid(0, 168, 144, IH * 8)
isolid(176, 168, IW * 8, IH * 8)
isolid(224, 72, 280, 112)
isolid(64, 112, 104, 128)

# ---------------------------------------------------------------------------
# Sprites
# ---------------------------------------------------------------------------


def make_hero():
    """16x32 frames: down(3) up(3) right(3)"""
    sheet = Image.new("RGBA", (16 * 9, 32), (0, 0, 0, 0))
    skin, skin_d = hexrgb("#f2c6a0"), hexrgb("#d9a07a")
    hair, hair_l = hexrgb("#3a2a5a"), hexrgb("#5d4a8a")
    shirt, shirt_d = hexrgb("#2ec4b6"), hexrgb("#1f8f86")
    scarf = hexrgb("#ff8c42")
    pants = hexrgb("#2b2d6e")
    boots = hexrgb("#6d4428")
    outline = hexrgb("#1a1c2c")
    for f in range(9):
        img = Image.new("RGBA", (16, 32), (0, 0, 0, 0))
        g = ImageDraw.Draw(img)
        facing = ["down", "up", "right"][f // 3]
        step = [0, 1, -1][f % 3]
        oy = 8  # content starts 8px down (24px tall hero)
        # legs
        ll, rl = (0, 0)
        if step == 1:
            ll, rl = -1, 1
        elif step == -1:
            ll, rl = 1, -1
        g.rectangle([4, oy + 17 + min(0, ll), 7, oy + 21 + ll], fill=pants)
        g.rectangle([8, oy + 17 + min(0, rl), 11, oy + 21 + rl], fill=pants)
        g.rectangle([4, oy + 21 + ll, 7, oy + 23], fill=boots)
        g.rectangle([8, oy + 21 + rl, 11, oy + 23], fill=boots)
        # body
        g.rectangle([3, oy + 10, 12, oy + 17], fill=shirt)
        g.rectangle([3, oy + 15, 12, oy + 17], fill=shirt_d)
        g.rectangle([2, oy + 11, 3, oy + 16], fill=shirt_d)
        g.rectangle([12, oy + 11, 13, oy + 16], fill=shirt_d)
        g.rectangle([2, oy + 16, 3, oy + 17], fill=skin)
        g.rectangle([12, oy + 16, 13, oy + 17], fill=skin)
        g.rectangle([4, oy + 9, 11, oy + 10], fill=scarf)
        if facing != "up":
            g.rectangle([10 if facing == "right" else 9, oy + 11, 11, oy + 13], fill=scarf)
        # head
        g.rectangle([3, oy + 1, 12, oy + 9], fill=skin)
        g.rectangle([3, oy + 0, 12, oy + 3], fill=hair)
        g.rectangle([4, oy - 1, 11, oy + 0], fill=hair)
        g.point((6, oy - 1), fill=hair_l)
        if facing == "down":
            g.rectangle([2, oy + 1, 3, oy + 6], fill=hair)
            g.rectangle([12, oy + 1, 13, oy + 6], fill=hair)
            g.point((5, oy + 5), fill=outline)
            g.point((10, oy + 5), fill=outline)
            g.point((4, oy + 7), fill=hexrgb("#ff9eb5"))
            g.point((11, oy + 7), fill=hexrgb("#ff9eb5"))
        elif facing == "up":
            g.rectangle([3, oy + 1, 12, oy + 8], fill=hair)
            g.rectangle([5, oy + 2, 9, oy + 3], fill=hair_l)
        else:
            g.rectangle([3, oy + 1, 7, oy + 7], fill=hair)
            g.rectangle([2, oy + 1, 3, oy + 8], fill=hair)
            g.point((10, oy + 5), fill=outline)
            g.point((11, oy + 7), fill=hexrgb("#ff9eb5"))
            g.point((13, oy + 6), fill=skin_d)
        sheet.paste(img, (f * 16, 0), img)
    return sheet


def make_wizard():
    sheet = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    robe, robe_d = hexrgb("#6a4c9c"), hexrgb("#4a3470")
    for f in range(2):
        img = Image.new("RGBA", (16, 32), (0, 0, 0, 0))
        g = ImageDraw.Draw(img)
        bob = f
        g.polygon([(3, 31), (8, 12 + bob), (13, 31)], fill=robe)
        g.polygon([(8, 12 + bob), (13, 31), (10, 31)], fill=robe_d)
        g.rectangle([5, 10 + bob, 10, 16 + bob], fill=hexrgb("#f2c6a0"))
        g.polygon([(5, 16 + bob), (10, 16 + bob), (8, 24 + bob)], fill=hexrgb("#ffffff"))
        g.point((6, 13 + bob), fill=hexrgb("#1a1c2c"))
        g.point((9, 13 + bob), fill=hexrgb("#1a1c2c"))
        g.polygon([(3, 11 + bob), (8, 0 + bob), (13, 11 + bob)], fill=robe)
        g.point((8, 5 + bob), fill=hexrgb("#ffd34d"))
        g.line([(14, 8), (14, 31)], fill=hexrgb("#8a5230"))
        glow = hexrgb("#7fe8ff") if f == 0 else hexrgb("#ffffff")
        g.rectangle([13, 6, 15, 8], fill=glow)
        sheet.paste(img, (f * 16, 0), img)
    return sheet


def make_dragon():
    """48x48, 3 frames of wing flapping"""
    sheet = Image.new("RGBA", (48 * 3, 48), (0, 0, 0, 0))
    body, body_d, belly = hexrgb("#3fbf8f"), hexrgb("#2a8a68"), hexrgb("#f4e3a1")
    wing, wing_d = hexrgb("#ff7a59"), hexrgb("#d94f3a")
    for f in range(3):
        img = Image.new("RGBA", (48, 48), (0, 0, 0, 0))
        g = ImageDraw.Draw(img)
        lift = [0, -5, 3][f]
        # wings
        g.polygon([(18, 24), (2, 8 + lift), (8, 26), (2, 30 + lift // 2)], fill=wing)
        g.polygon([(18, 24), (8, 26), (2, 30 + lift // 2)], fill=wing_d)
        g.polygon([(30, 24), (46, 8 + lift), (40, 26), (46, 30 + lift // 2)], fill=wing)
        g.polygon([(30, 24), (40, 26), (46, 30 + lift // 2)], fill=wing_d)
        # tail
        g.polygon([(28, 40), (44, 44), (46, 38), (40, 42)], fill=body_d)
        # body
        g.ellipse([12, 20, 36, 46], fill=body)
        g.ellipse([17, 28, 31, 46], fill=belly)
        # head
        g.ellipse([14, 4, 34, 24], fill=body)
        g.ellipse([18, 14, 30, 24], fill=hexrgb("#5fd8a8"))
        g.polygon([(16, 8), (14, 0), (20, 6)], fill=hexrgb("#ffd34d"))
        g.polygon([(32, 8), (34, 0), (28, 6)], fill=hexrgb("#ffd34d"))
        g.rectangle([19, 11, 21, 14], fill=hexrgb("#1a1c2c"))
        g.rectangle([27, 11, 29, 14], fill=hexrgb("#1a1c2c"))
        g.point((19, 11), fill=hexrgb("#ffffff"))
        g.point((27, 11), fill=hexrgb("#ffffff"))
        g.point((22, 19), fill=hexrgb("#1a1c2c"))
        g.point((26, 19), fill=hexrgb("#1a1c2c"))
        g.point((17, 17), fill=hexrgb("#ff9eb5"))
        g.point((31, 17), fill=hexrgb("#ff9eb5"))
        # feet
        g.rectangle([15, 44, 21, 47], fill=body_d)
        g.rectangle([27, 44, 33, 47], fill=body_d)
        sheet.paste(img, (f * 48, 0), img)
    return sheet


def make_butterfly(c1, c2):
    sheet = Image.new("RGBA", (32, 16), (0, 0, 0, 0))
    for f in range(2):
        img = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
        g = ImageDraw.Draw(img)
        if f == 0:
            g.ellipse([2, 3, 7, 8], fill=hexrgb(c1))
            g.ellipse([9, 3, 14, 8], fill=hexrgb(c1))
            g.ellipse([3, 8, 7, 11], fill=hexrgb(c2))
            g.ellipse([9, 8, 13, 11], fill=hexrgb(c2))
        else:
            g.ellipse([5, 3, 7, 9], fill=hexrgb(c1))
            g.ellipse([9, 3, 11, 9], fill=hexrgb(c1))
            g.ellipse([5, 8, 7, 11], fill=hexrgb(c2))
            g.ellipse([9, 8, 11, 11], fill=hexrgb(c2))
        g.line([(8, 4), (8, 11)], fill=hexrgb("#1a1c2c"))
        sheet.paste(img, (f * 16, 0), img)
    return sheet


def make_sign():
    img = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    g = ImageDraw.Draw(img)
    g.rectangle([7, 8, 8, 15], fill=hexrgb("#6d4428"))
    g.rectangle([1, 1, 14, 9], fill=hexrgb("#8a5230"))
    g.rectangle([2, 2, 13, 8], fill=hexrgb("#c9995a"))
    for x in range(4, 12, 2):
        g.point((x, 4), fill=hexrgb("#5e3a22"))
        g.point((x + 1, 6), fill=hexrgb("#5e3a22"))
    return img


def make_fire():
    sheet = Image.new("RGBA", (48, 16), (0, 0, 0, 0))
    for f in range(3):
        img = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
        g = ImageDraw.Draw(img)
        h = [0, 2, 1][f]
        g.polygon([(2, 15), (8, 1 + h), (14, 15)], fill=hexrgb("#ff5c3a"))
        g.polygon([(4, 15), (8, 5 + h), (12, 15)], fill=hexrgb("#ffa63a"))
        g.polygon([(6, 15), (8, 9 + h), (10, 15)], fill=hexrgb("#fff1a8"))
        sheet.paste(img, (f * 16, 0), img)
    return sheet


def make_cat():
    sheet = Image.new("RGBA", (32, 16), (0, 0, 0, 0))
    for f in range(2):
        img = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
        g = ImageDraw.Draw(img)
        breathe = f
        g.ellipse([1, 8 - breathe, 13, 15], fill=hexrgb("#ff9e4a"))
        g.ellipse([9, 6 - breathe, 15, 12], fill=hexrgb("#ff9e4a"))
        g.polygon([(10, 7 - breathe), (11, 4 - breathe), (12, 7 - breathe)], fill=hexrgb("#ff9e4a"))
        g.polygon([(13, 7 - breathe), (14, 4 - breathe), (15, 7 - breathe)], fill=hexrgb("#ff9e4a"))
        g.line([(11, 9 - breathe), (12, 9 - breathe)], fill=hexrgb("#1a1c2c"))
        g.line([(3, 11), (8, 11)], fill=hexrgb("#d9772f"))
        g.line([(0, 14), (3, 12)], fill=hexrgb("#d9772f"))
        sheet.paste(img, (f * 16, 0), img)
    return sheet


def tiles_for(frame_x, w, h):
    """Metasprite tiles (8x16 slices) for one frame placed at sheet x"""
    tiles = []
    rows = h // 16
    for row in range(rows):
        for col in range(w // 8):
            tiles.append({
                "id": uid(f"tile/{frame_x}/{w}/{h}/{row}/{col}/{rng.random()}"),
                "x": col * 8 - max(0, w // 2 - 8),
                "y": (rows - 1 - row) * 16,
                "sliceX": frame_x + col * 8,
                "sliceY": row * 16,
                "flipX": False,
                "flipY": False,
                "palette": 0,
                "paletteIndex": 0,
                "objPalette": "OBP0",
                "priority": False,
            })
    return tiles


def sprite_resource(name, filename, w, h, sheet_w, animations, anim_type, flip_left, bounds):
    anims = []
    for i in range(8):
        frames = animations[i] if i < len(animations) else animations[0]
        anims.append({
            "id": uid(f"sprite/{name}/anim/{i}"),
            "frames": [
                {"id": uid(f"sprite/{name}/anim/{i}/frame/{j}"), "tiles": tiles_for(fx, w, h)}
                for j, fx in enumerate(frames)
            ],
        })
    bx, by, bw, bh = bounds
    return {
        "_resourceType": "sprite",
        "id": uid(f"sprite/{name}"),
        "name": name,
        "symbol": f"sprite_{name}",
        "numTiles": (w // 8) * (h // 16),
        "canvasOriginX": 0,
        "canvasOriginY": 0,
        "canvasWidth": w,
        "canvasHeight": h,
        "boundsX": bx,
        "boundsY": by,
        "boundsWidth": bw,
        "boundsHeight": bh,
        "animSpeed": 15,
        "filename": filename,
        "width": sheet_w,
        "height": h,
        "states": [{
            "id": uid(f"sprite/{name}/state"),
            "name": "",
            "animationType": anim_type,
            "flipLeft": flip_left,
            "animations": anims,
        }],
    }


# ---------------------------------------------------------------------------
# Write the project
# ---------------------------------------------------------------------------

if os.path.exists(OUT):
    shutil.rmtree(OUT)
assets = os.path.join(OUT, "assets")
for folder in ["backgrounds", "sprites", "fonts", "emotes", "ui", "avatars", "music", "sounds", "tilesets"]:
    os.makedirs(os.path.join(assets, folder), exist_ok=True)

meadow.save(os.path.join(assets, "backgrounds", "meadow.png"))
inside.save(os.path.join(assets, "backgrounds", "cottage.png"))


def bg_res(name, filename, w, h):
    return {
        "_resourceType": "background",
        "id": uid(f"bg/{name}"),
        "name": name,
        "symbol": f"bg_{name}",
        "filename": filename,
        "width": w,
        "height": h,
        "imageWidth": w * 8,
        "imageHeight": h * 8,
        "autoColor": False,
    }


write_json(os.path.join(assets, "backgrounds", "meadow.png.gbsres"), bg_res("meadow", "meadow.png", MW, MH))
write_json(os.path.join(assets, "backgrounds", "cottage.png.gbsres"), bg_res("cottage", "cottage.png", IW, IH))

# Hero: animation slots right,left,up,down, moving right,left,up,down
hero = make_hero()
hero.save(os.path.join(assets, "sprites", "hero.png"))
F = lambda i: i * 16  # noqa: E731
hero_anims = [
    [F(6)], [F(6)], [F(3)], [F(0)],
    [F(7), F(6), F(8), F(6)], [F(7), F(6), F(8), F(6)],
    [F(4), F(3), F(5), F(3)], [F(1), F(0), F(2), F(0)],
]
sprites = {
    "hero": sprite_resource("hero", "hero.png", 16, 32, hero.width, hero_anims, "multi_movement", True, (0, 0, 16, 8)),
}
make_wizard().save(os.path.join(assets, "sprites", "wizard.png"))
sprites["wizard"] = sprite_resource("wizard", "wizard.png", 16, 32, 32, [[0, 16]], "fixed", False, (0, 0, 16, 8))
make_dragon().save(os.path.join(assets, "sprites", "dragon.png"))
sprites["dragon"] = sprite_resource("dragon", "dragon.png", 48, 48, 144, [[0, 48, 96, 48]], "fixed", False, (-16, -16, 48, 24))
for name, c1, c2 in [("butterfly_pink", "#ff5c8a", "#ffb3c8"), ("butterfly_blue", "#29adff", "#a8e0ff"), ("butterfly_gold", "#ffd34d", "#fff1a8")]:
    make_butterfly(c1, c2).save(os.path.join(assets, "sprites", f"{name}.png"))
    sprites[name] = sprite_resource(name, f"{name}.png", 16, 16, 32, [[0, 16]], "fixed", False, (4, -6, 8, 6))
make_sign().save(os.path.join(assets, "sprites", "sign.png"))
sprites["sign"] = sprite_resource("sign", "sign.png", 16, 16, 16, [[0]], "fixed", False, (0, -8, 16, 16))
make_fire().save(os.path.join(assets, "sprites", "fire.png"))
sprites["fire"] = sprite_resource("fire", "fire.png", 16, 16, 48, [[0, 16, 32]], "fixed", False, (0, -8, 16, 16))
make_cat().save(os.path.join(assets, "sprites", "cat.png"))
sprites["cat"] = sprite_resource("cat", "cat.png", 16, 16, 32, [[0, 16]], "fixed", False, (0, -8, 16, 16))
for name, res in sprites.items():
    write_json(os.path.join(assets, "sprites", f"{res['filename']}.gbsres"), res)

# Font, emotes (recoloured from the GB sample), UI
for f in ["gbs-mono.png", "gbs-mono.json", "gbs-mono.png.gbsres"]:
    shutil.copy(os.path.join(GB, "assets", "fonts", f), os.path.join(assets, "fonts", f))
font_id = json.load(open(os.path.join(GB, "assets", "fonts", "gbs-mono.png.gbsres")))["id"]
recolor = {
    (7, 24, 33): hexrgb("#2b2140"),
    (48, 104, 80): hexrgb("#e04a6b"),
    (134, 192, 108): hexrgb("#ff9eb5"),
    (224, 248, 207): hexrgb("#ffffff"),
}
emote_ids = {}
for name in ["love", "music", "sleep", "question", "shock"]:
    src = Image.open(os.path.join(GB, "assets", "emotes", f"{name}.png")).convert("RGBA")
    out = Image.new("RGBA", src.size, (0, 0, 0, 0))
    for y in range(src.height):
        for x in range(src.width):
            r, g, b, a = src.getpixel((x, y))
            if (r, g, b) == (101, 255, 0) or a == 0:
                continue
            out.putpixel((x, y), recolor.get((r, g, b), (r, g, b)) + (255,))
    out.save(os.path.join(assets, "emotes", f"{name}.png"))
    res = json.load(open(os.path.join(GB, "assets", "emotes", f"{name}.png.gbsres")))
    emote_ids[name] = res["id"]
    write_json(os.path.join(assets, "emotes", f"{name}.png.gbsres"), res)

frame = Image.new("RGB", (24, 24), hexrgb("#fff4dc"))
fd = ImageDraw.Draw(frame)
fd.rectangle([0, 0, 23, 23], outline=hexrgb("#1a1c2c"))
fd.rectangle([1, 1, 22, 22], outline=hexrgb("#f4b41b"))
fd.rectangle([2, 2, 21, 21], outline=hexrgb("#c98a12"))
for p in [(0, 0), (23, 0), (0, 23), (23, 23)]:
    frame.putpixel(p, hexrgb("#fff4dc"))
frame.save(os.path.join(assets, "ui", "frame.png"))
shutil.copy(os.path.join(GB, "assets", "ui", "cursor.png"), os.path.join(assets, "ui", "cursor.png"))

# Scenes ----------------------------------------------------------------------

MEADOW_ID = uid("scene/meadow")
COTTAGE_ID = uid("scene/cottage")
VAR_INTRO = "0"
VAR_DRAGON = "1"


def actor(name, sprite, x, y, script=None, update=None, start=None, direction="down", animate=False, speed=1, anim_speed=15, index=0):
    return {
        "_resourceType": "actor",
        "id": uid(f"actor/{name}"),
        "_index": index,
        "symbol": "actor_" + name.lower().replace(" ", "_"),
        "prefabId": "",
        "name": name,
        "coordinateType": "tiles",
        "x": x,
        "y": y,
        "frame": 0,
        "animate": animate,
        "spriteSheetId": sprites[sprite]["id"],
        "paletteId": "",
        "direction": direction,
        "moveSpeed": speed,
        "animSpeed": anim_speed,
        "isPinned": False,
        "persistent": False,
        "collisionGroup": "",
        "collisionExtraFlags": [],
        "prefabScriptOverrides": {},
        "script": script or [],
        "startScript": start or [],
        "updateScript": update or [],
        "hit1Script": [],
        "hit2Script": [],
        "hit3Script": [],
    }


def trigger(name, x, y, w, h, script, index=0):
    return {
        "_resourceType": "trigger",
        "id": uid(f"trigger/{name}"),
        "_index": index,
        "symbol": "trigger_" + name,
        "prefabId": "",
        "name": name,
        "x": x,
        "y": y,
        "width": w,
        "height": h,
        "prefabScriptOverrides": {},
        "script": script,
        "leaveScript": [],
    }


def scene(sid, name, bg, w, h, collisions, script, x, y):
    return {
        "_resourceType": "scene",
        "id": sid,
        "_index": 0,
        "type": "TOPDOWN",
        "name": name,
        "symbol": "scene_" + name.lower().replace(" ", "_"),
        "x": x,
        "y": y,
        "width": w,
        "height": h,
        "backgroundId": uid(f"bg/{bg}"),
        "tilesetId": "",
        "colorModeOverride": "none",
        "paletteIds": [],
        "spritePaletteIds": [],
        "autoFadeSpeed": 1,
        "script": script,
        "playerHit1Script": [],
        "playerHit2Script": [],
        "playerHit3Script": [],
        "collisions": compress(collisions),
    }


meadow_init = [
    ev("EVENT_IF_TRUE", {"variable": VAR_INTRO, "__collapseElse": False}, {
        "true": [],
        "false": [
            ev("EVENT_WAIT", {"time": num(0.6), "frames": num(36)}),
            text(
                "Welcome to Overscan!",
                "This meadow is 512x288 pixels in full colour, on a 320x180 screen.",
                "No 4-shade palettes, no tile limits, no sprites-per-line cap.",
                "Walk with the arrow keys. Press Z to talk.",
            ),
            ev("EVENT_SET_TRUE", {"variable": VAR_INTRO}),
        ],
    }),
]

wizard_script = [
    text("I'm Pixel, keeper of the Uncapped profile.", "Every limit you know from Game Boy mode is just a setting here."),
    ev("EVENT_CHOICE", {"variable": "L0", "trueText": "Show me!", "falseText": "Maybe later"}),
    ev("EVENT_IF_TRUE", {"variable": "L0"}, {
        "true": [
            ev("EVENT_CAMERA_SHAKE", {"time": 0.4, "magnitude": num(3)}),
            ev("EVENT_ACTOR_EMOTE", {"actorId": uid("actor/Dragon"), "emoteId": emote_ids["love"]}),
            text("Ta-da! A 48x48 dragon, two dozen butterflies and true colour, all at once.", "Your Game Boy projects still work too. Pick a profile per project."),
        ],
        "false": [text("Come back any time!")],
    }),
]

dragon_script = [
    ev("EVENT_ACTOR_EMOTE", {"actorId": "$self$", "emoteId": emote_ids["music"]}),
    ev("EVENT_INC_VALUE", {"variable": VAR_DRAGON}),
    text("Rawr! I'm 48x48 pixels.", "On a Game Boy I'd need 18 hardware sprites and break the 10-per-line limit."),
    ev("EVENT_IF_VALUE", {"variable": VAR_DRAGON, "operator": ">=", "comparator": num(3)}, {
        "true": [text("You've visited me $01$ times. Variables work exactly like GB Studio.")],
        "false": [],
    }),
]

sign_script = [text("Overscan Meadow", "North: the cottage. East: the lake.")]

meadow_actors = [
    actor("Wizard", "wizard", 22, 22, script=wizard_script, animate=True, anim_speed=31, index=0),
    actor("Dragon", "dragon", 50, 15, script=dragon_script, animate=True, anim_speed=7, index=1),
    actor("Sign", "sign", 18, 24, script=sign_script, index=2),
]

# Butterflies: each loops a little flight path
for i in range(24):
    bx = rng.randint(6, 40)
    by = rng.randint(16, 33)
    if coll[by * MW + bx] or coll[by * MW + bx + 1]:
        by = 30
    kind = ["butterfly_pink", "butterfly_blue", "butterfly_gold"][i % 3]
    dx, dy = rng.choice([(3, -2), (-3, -1), (2, 2), (-2, 2), (4, 0), (0, -3)])
    flight = [
        ev("EVENT_ACTOR_MOVE_RELATIVE", {"actorId": "$self$", "x": num(dx), "y": num(dy), "moveType": "diagonal", "useCollisions": False, "collideWith": []}),
        ev("EVENT_WAIT", {"time": num(0.2 + (i % 5) * 0.1), "frames": num(12)}),
        ev("EVENT_ACTOR_MOVE_RELATIVE", {"actorId": "$self$", "x": num(-dx), "y": num(-dy), "moveType": "diagonal", "useCollisions": False, "collideWith": []}),
        ev("EVENT_WAIT", {"time": num(0.3 + (i % 3) * 0.1), "frames": num(18)}),
    ]
    meadow_actors.append(actor(
        f"Butterfly {i + 1}", kind, bx, by,
        start=[ev("EVENT_ACTOR_COLLISIONS_DISABLE", {"actorId": "$self$"})],
        update=flight, animate=True, speed=0.5, anim_speed=7, index=3 + i,
    ))

meadow_triggers = [
    trigger("cottage_door", 15, 20, 2, 1, [
        ev("EVENT_SWITCH_SCENE", {"sceneId": COTTAGE_ID, "x": num(19), "y": num(19), "direction": "up", "fadeSpeed": "2"}),
    ]),
]

cottage_triggers = [
    trigger("cottage_exit", 18, 21, 4, 1, [
        ev("EVENT_SWITCH_SCENE", {"sceneId": MEADOW_ID, "x": num(15), "y": num(22), "direction": "down", "fadeSpeed": "2"}),
    ]),
]

cottage_actors = [
    actor("Fire", "fire", 19, 8, animate=True, anim_speed=7, script=[text("A cosy fire crackles.")], index=0),
    actor("Cat", "cat", 21, 16, animate=True, anim_speed=31, script=[
        ev("EVENT_ACTOR_EMOTE", {"actorId": "$self$", "emoteId": emote_ids["sleep"]}),
        text("Zzz... purr..."),
    ], index=1),
]

scenes_dir = os.path.join(OUT, "project", "scenes")
for sid, name, bg, w, h, c, script, actors, triggers, sx, sy in [
    (MEADOW_ID, "Overscan Meadow", "meadow", MW, MH, coll, meadow_init, meadow_actors, meadow_triggers, 100, 100),
    (COTTAGE_ID, "Cottage", "cottage", IW, IH, icoll, [], cottage_actors, cottage_triggers, 700, 100),
]:
    folder = os.path.join(scenes_dir, name.lower().replace(" ", "_"))
    write_json(os.path.join(folder, "scene.gbsres"), scene(sid, name, bg, w, h, c, script, sx, sy))
    for a in actors:
        write_json(os.path.join(folder, "actors", a["symbol"].replace("actor_", "") + ".gbsres"), a)
    for t in triggers:
        write_json(os.path.join(folder, "triggers", t["symbol"].replace("trigger_", "") + ".gbsres"), t)

write_json(os.path.join(OUT, "project.gbsproj"), {
    "_resourceType": "project",
    "name": "___PROJECT_NAME___",
    "author": "___AUTHOR___",
    "notes": "Overscan showcase: an Uncapped profile project.",
    "_version": "4.2.0",
    "_release": "10",
})
write_json(os.path.join(OUT, "project", "settings.gbsres"), {
    "_resourceType": "settings",
    "startSceneId": MEADOW_ID,
    "startX": 30,
    "startY": 26,
    "startMoveSpeed": 1.5,
    "startAnimSpeed": 7,
    "startDirection": "down",
    "defaultFontId": font_id,
    "defaultPlayerSprites": {k: sprites["hero"]["id"] for k in ["TOPDOWN", "ADVENTURE", "PLATFORM", "POINTNCLICK", "SHMUP"]},
    "platformProfile": "uncapped",
    "overscanScreenWidth": 320,
    "overscanScreenHeight": 180,
    "colorMode": "color",
    "spriteMode": "8x16",
})
write_json(os.path.join(OUT, "project", "variables.gbsres"), {
    "_resourceType": "variables",
    "variables": [
        {"id": VAR_INTRO, "name": "Intro Seen", "symbol": "var_intro_seen"},
        {"id": VAR_DRAGON, "name": "Dragon Visits", "symbol": "var_dragon_visits"},
    ],
    "constants": [],
})
write_json(os.path.join(OUT, "project", "engine_field_values.gbsres"), {
    "_resourceType": "engineFieldValues",
    "engineFieldValues": [{"id": "topdown_grid", "value": 8}],
})
with open(os.path.join(OUT, ".gitignore"), "w") as f:
    f.write("build/\n")
print("Wrote", OUT)
