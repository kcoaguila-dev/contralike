#!/usr/bin/env python3
"""
Generate 16-bit neo-arcade pixel-art weapon pickup capsule sprites (24x24)
for Contralike ("Steel Run") — replacing the placeholder yellow rectangles.

Outputs to public/assets/sprites/:
  - pickup_blaster.png (B — gold)
  - pickup_spread.png  (S — crimson/orange)
  - pickup_laser.png   (L — electric cyan)
  - pickup_arc.png     (A — acid lime)
"""
from __future__ import annotations

import os
from PIL import Image, ImageDraw

OUT_DIR = os.path.join("public", "assets", "sprites")

# 5x7 crisp pixel font bitmaps for B, S, L, A
LETTERS: dict[str, list[str]] = {
    "B": [
        "11110",
        "10001",
        "10001",
        "11110",
        "10001",
        "10001",
        "11110",
    ],
    "S": [
        "01111",
        "10000",
        "10000",
        "01110",
        "00001",
        "00001",
        "11110",
    ],
    "L": [
        "10000",
        "10000",
        "10000",
        "10000",
        "10000",
        "10000",
        "11111",
    ],
    "A": [
        "01110",
        "10001",
        "10001",
        "11111",
        "10001",
        "10001",
        "10001",
    ],
    "F": [
        "11111",
        "10000",
        "10000",
        "11110",
        "10000",
        "10000",
        "10000",
    ],
}

SPECS = [
    ("blaster", "B", (255, 224, 102), (180, 120, 20), (255, 250, 200)),
    ("spread",  "S", (255, 110, 64),  (165, 36, 24),  (255, 210, 160)),
    ("laser",   "L", (56, 220, 248),  (14, 110, 155), (210, 250, 255)),
    ("arc",     "A", (163, 255, 92),  (58, 130, 28),  (230, 255, 195)),
    ("flame",   "F", (255, 140, 66),  (165, 52, 16),  (255, 232, 140)),
]


def build_capsule(letter: str, core: tuple[int, int, int], dark: tuple[int, int, int], hi: tuple[int, int, int]) -> Image.Image:
    im = Image.new("RGBA", (24, 24), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)

    # Outer dark outline for 16-bit readability against any biome floor
    d.rounded_rectangle([1, 4, 22, 19], radius=4, fill=(10, 12, 18, 255))
    # Metallic silver/slate side fins (Contra falcon-pod inspired)
    d.rectangle([2, 7, 4, 16], fill=(120, 136, 158, 255))
    d.rectangle([19, 7, 21, 16], fill=(120, 136, 158, 255))
    d.rectangle([2, 7, 4, 8], fill=(210, 224, 240, 255))
    d.rectangle([19, 7, 21, 8], fill=(210, 224, 240, 255))
    d.rectangle([2, 15, 4, 16], fill=(56, 66, 82, 255))
    d.rectangle([19, 15, 21, 16], fill=(56, 66, 82, 255))

    # Central beveled armored pod
    d.rounded_rectangle([5, 5, 18, 18], radius=2, fill=dark)
    d.rectangle([6, 6, 17, 17], fill=(20, 26, 36, 255))
    # Colored top & bottom trim bars
    d.rectangle([6, 5, 17, 6], fill=core)
    d.rectangle([6, 17, 17, 18], fill=dark)
    # Specular corner pixels
    d.point((6, 5), fill=hi)
    d.point((7, 5), fill=hi)

    # Crisp 5x7 letter badge centered at (9, 8)
    px = im.load()
    grid = LETTERS[letter]
    for r, row in enumerate(grid):
        for c, ch in enumerate(row):
            if ch == "1":
                # Drop shadow
                px[10 + c, 9 + r] = (8, 10, 14, 255)
                # Glowing letter pixel
                px[9 + c, 8 + r] = (hi[0], hi[1], hi[2], 255) if r <= 1 else (core[0], core[1], core[2], 255)

    return im


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    for name, letter, core, dark, hi in SPECS:
        im = build_capsule(letter, core, dark, hi)
        path = os.path.join(OUT_DIR, f"pickup_{name}.png")
        im.save(path)
        print(f"Wrote {path} ({im.size[0]}x{im.size[1]})")


if __name__ == "__main__":
    main()
