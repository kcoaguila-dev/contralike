#!/usr/bin/env python3
"""
Generate 16-bit neo-arcade pixel-art FX sprites for Contralike ("Steel Run"),
replacing the remaining procedural vector placeholders (WP1.2).

Outputs to public/assets/sprites/:
  - flame_vent.png    (32x12 armored floor grate, glowing heat slots)
  - flame_jet.png     (64x32 strip: 2 frames of 32x32 flame column)
  - revive_beacon.png (24x24 medic beacon shown above downed teammates)
  - drop_pod.png      (36x48 armored orbital drop-pod capsule)

Style matches build_pickup_sprites.py: near-black outlines, flat metal
panels with a 1px top highlight, and one hot accent color per sprite.
All sprites are drawn at native resolution; the renderer scales them
with scaleMode 'nearest'.
"""
from __future__ import annotations

import os
from PIL import Image, ImageDraw

OUT_DIR = os.path.join("public", "assets", "sprites")

OUTLINE = (10, 10, 14, 255)
STEEL_D = (51, 65, 85, 255)
STEEL = (100, 116, 139, 255)
STEEL_L = (148, 163, 184, 255)
DARK = (28, 25, 23, 255)
ORANGE = (249, 115, 22, 255)
FLAME_O = (255, 106, 0, 255)
FLAME_M = (255, 140, 66, 255)
FLAME_C = (255, 210, 62, 255)
WHITE_HOT = (255, 244, 214, 255)
RED = (239, 68, 68, 255)
RED_D = (153, 27, 27, 255)
WHITE = (226, 232, 240, 255)
CYAN = (103, 232, 249, 255)
CYAN_D = (8, 145, 178, 255)


def px(d: ImageDraw.ImageDraw, x: int, y: int, w: int, h: int, c) -> None:
    d.rectangle([x, y, x + w - 1, y + h - 1], fill=c)


def flame_vent() -> Image.Image:
    img = Image.new("RGBA", (32, 12), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    px(d, 0, 2, 32, 10, OUTLINE)          # armored housing
    px(d, 1, 3, 30, 8, STEEL_D)
    px(d, 1, 3, 30, 1, STEEL_L)           # top highlight
    for bx in (5, 13, 21, 29):            # grate bars
        px(d, bx, 4, 2, 7, STEEL)
    for gx in (2, 10, 18, 26):            # glowing heat slots
        px(d, gx, 5, 4, 5, ORANGE)
        px(d, gx + 1, 6, 2, 3, FLAME_C)
    for rx in (1, 30):                    # rivets
        px(d, rx, 3, 1, 1, STEEL_L)
        px(d, rx, 10, 1, 1, STEEL_L)
    return img


def _jet_frame(d: ImageDraw.ImageDraw, ox: int, tall: bool) -> None:
    # Stepped flame tongues: outer orange, mid, core, white-hot base.
    cols = [
        (2, 26), (5, 30), (8, 22), (11, 31), (14, 27), (17, 31), (20, 23), (23, 30), (26, 25), (29, 28),
    ]
    for i, (cx, h) in enumerate(cols):
        if tall and i % 2 == 0:
            h = min(31, h + 2)
        if not tall and i % 2 == 1:
            h = min(31, h + 2)
        top = 32 - h
        px(d, ox + cx, top, 3, h, FLAME_O)
        px(d, ox + cx, top + 3, 3, h - 3, FLAME_M)
        if h > 10:
            px(d, ox + cx + 1, top + 7, 1, h - 7, FLAME_C)
    px(d, ox + 2, 29, 28, 3, FLAME_C)     # hot base
    px(d, ox + 6, 30, 20, 2, WHITE_HOT)


def flame_jet() -> Image.Image:
    img = Image.new("RGBA", (64, 32), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    _jet_frame(d, 0, True)
    _jet_frame(d, 32, False)
    return img


def revive_beacon() -> Image.Image:
    img = Image.new("RGBA", (24, 24), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse([1, 1, 22, 22], outline=OUTLINE, width=2)
    d.ellipse([2, 2, 21, 21], fill=WHITE, outline=RED_D, width=1)
    px(d, 10, 6, 4, 12, RED)              # medic cross
    px(d, 6, 10, 12, 4, RED)
    px(d, 11, 7, 2, 10, (248, 113, 113, 255))
    px(d, 7, 11, 10, 2, (248, 113, 113, 255))
    px(d, 11, 1, 2, 2, FLAME_C)           # beacon light on top
    return img


def drop_pod() -> Image.Image:
    img = Image.new("RGBA", (36, 48), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    px(d, 8, 2, 20, 40, OUTLINE)          # capsule body
    px(d, 9, 3, 18, 38, STEEL_D)
    px(d, 11, 3, 3, 38, STEEL)            # left panel shading
    px(d, 10, 3, 16, 1, STEEL_L)
    px(d, 13, 8, 10, 10, OUTLINE)         # window
    px(d, 14, 9, 8, 8, CYAN_D)
    px(d, 15, 10, 5, 5, CYAN)
    px(d, 15, 10, 2, 2, WHITE)
    for fy in (24, 30):                   # hull stripes
        px(d, 10, fy, 16, 2, ORANGE if fy == 24 else STEEL)
    px(d, 2, 30, 6, 10, OUTLINE)          # fins
    px(d, 28, 30, 6, 10, OUTLINE)
    px(d, 3, 31, 4, 8, STEEL_D)
    px(d, 29, 31, 4, 8, STEEL_D)
    px(d, 13, 42, 10, 3, OUTLINE)         # nozzle
    px(d, 15, 45, 6, 2, FLAME_O)          # thruster glow
    px(d, 16, 47, 4, 1, FLAME_C)
    return img


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    expected = {
        "flame_vent": (32, 12),
        "flame_jet": (64, 32),
        "revive_beacon": (24, 24),
        "drop_pod": (36, 48),
    }
    for name, img in [
        ("flame_vent", flame_vent()),
        ("flame_jet", flame_jet()),
        ("revive_beacon", revive_beacon()),
        ("drop_pod", drop_pod()),
    ]:
        assert img.size == expected[name], f"{name}: {img.size} != {expected[name]}"
        path = os.path.join(OUT_DIR, f"{name}.png")
        img.save(path)
        print(f"wrote {path} {img.size}")


if __name__ == "__main__":
    main()
