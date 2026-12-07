# Draws T3 Monitor's app icons: T3 Code's own "T3" mark as pixels, white fading to grey downwards
# like T3's icon, lit from the top right. Writes icons/variants/*.png and a sheet; --pick vN copies
# that variant into src/appmeta/.
#   python3 tools/build-icons.py [--pick v4]
import sys, os, shutil
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "icons", "variants")

# Tones, top to bottom (T3's icon: white at the top, grey at the bottom). "h" is the highlight
# on the top and right edges, "s" the shadow on the bottom and left.
TONE = {"h": (255, 255, 255), "m": (205, 205, 210), "s": (130, 130, 138)}

FRONT = {
    # v1: T with a 2-row bar and 2 px stem; 3 is 3 px wide with 1 px strokes
    "v1": ["####.###",
           "####...#",
           ".##....#",
           ".##..###",
           ".##....#",
           ".##....#",
           ".##..###",
           "........"],
    # v2: T 3 px wide; a bold 3, 4 px wide, with 2 px strokes
    "v2": ["###.####",
           "###.####",
           ".#....##",
           ".#...###",
           ".#...###",
           ".#....##",
           ".#..####",
           ".#..####"],
    # v3: both bold, 7 rows, T 4 px with 2 px stem, 3 with a 2 px right side, joined by tone
    "v3": ["#######.",
           "####..##",
           ".##..##.",
           ".##...##",
           ".##...##",
           ".##.###.",
           "........",
           "........"],
    # v4: a small font T3, 5 rows tall, centred
    "v4": ["........",
           ".###.###",
           "..#....#",
           "..#..###",
           "..#....#",
           "..#..###",
           "........",
           "........"],
}

BACK = {
    # v1: the bold v2 shape at 11x11 in one grey
    "v1": ["...........",
           "######.####",
           "######.####",
           "..##.....##",
           "..##....###",
           "..##....###",
           "..##.....##",
           "..##..#####",
           "..##..####.",
           "...........",
           "..........."],
    # v4: the thin v4 font at 11x11: 1 px strokes, 7 rows, centred
    "v4": ["...........",
           "...........",
           "#####..####",
           "..#.......#",
           "..#.......#",
           "..#.....###",
           "..#.......#",
           "..#.......#",
           "..#....####",
           "...........",
           "..........."],
}

def tone(grid, x, y):
    """T3's gradient: white at the top, light grey in the middle, grey at the bottom. The right edge of
    the middle band stays white (lit from the top right), so each letter keeps three tones."""
    rows = [i for i, r in enumerate(grid) if "#" in r]
    t = (y - rows[0]) / max(1, rows[-1] - rows[0])
    right_edge = x + 1 >= len(grid[y]) or grid[y][x + 1] != "#"
    if t <= 0.3:
        return TONE["h"]
    if t <= 0.7:
        return TONE["h"] if right_edge else TONE["m"]
    return TONE["m"] if right_edge else TONE["s"]

def front(grid):
    im = Image.new("RGBA", (8, 8), (0, 0, 0, 0))
    for y, row in enumerate(grid):
        for x, c in enumerate(row):
            if c == "#":
                im.putpixel((x, y), tone(grid, x, y) + (255,))
    return im

def back(grid):
    im = Image.new("LA", (11, 11), (0, 0))
    for y, row in enumerate(grid):
        for x, c in enumerate(row):
            if c == "#":
                im.putpixel((x, y), (0x88, 255))
    return im

def lonely(grid):
    """Every lit pixel must touch another side-on (no stray pixels)."""
    bad = []
    for y, row in enumerate(grid):
        for x, c in enumerate(row):
            if c != "#":
                continue
            n = [(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)]
            if not any(0 <= a < len(row) and 0 <= b < len(grid) and grid[b][a] == "#" for a, b in n):
                bad.append((x, y))
    return bad

os.makedirs(OUT, exist_ok=True)
S, GAP = 24, 24
names = list(FRONT)
sheet = Image.new("RGB", (len(names) * (8 * S + GAP) + 11 * S, 11 * S), (0, 0, 0))
for i, name in enumerate(names):
    assert not lonely(FRONT[name]), f"{name}: stray pixels {lonely(FRONT[name])}"
    im = front(FRONT[name])
    im.save(os.path.join(OUT, f"{name}-front_8x8.png"))
    sheet.paste(im.resize((8 * S, 8 * S), Image.NEAREST), (i * (8 * S + GAP), 0), im.resize((8 * S, 8 * S), Image.NEAREST))
for bn in BACK:
    assert not lonely(BACK[bn]), f"back {bn}: stray pixels"
    back(BACK[bn]).save(os.path.join(OUT, f"{bn}-back_11x11.png"))
b = back(BACK["v4"])
bb = b.convert("RGBA").resize((11 * S, 11 * S), Image.NEAREST)
sheet.paste(bb, (len(names) * (8 * S + GAP), 0), bb)
sheet.save(os.path.join(OUT, "sheet.png"))
print("wrote", ", ".join(names), "+ back", ", ".join(BACK))

if "--pick" in sys.argv:
    pick = sys.argv[sys.argv.index("--pick") + 1]
    front(FRONT[pick]).save(os.path.join(ROOT, "src/appmeta/icon_front_8x8.png"))
    back(BACK.get(pick, BACK["v1"])).save(os.path.join(ROOT, "src/appmeta/icon_back_11x11.png"))
    print("picked", pick)
