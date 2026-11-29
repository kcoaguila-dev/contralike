#!/usr/bin/env python3
"""
Generate 16-bit neo-arcade pixel-art boss attack FX & Stage 6 multi-part turret
sprites under public/assets/sprites/:
  - fx_shockwave.png   (56x24 -> 2-frame 28x24 rolling ground shockwave)
  - fx_parry_core.png  (40x20 -> 2-frame 20x20 glowing cyan/gold parryable orb)
  - fx_mortar.png      (16x16 -> armored molten artillery shell)
  - fx_ice_shard.png   (18x12 -> crystalline cyan cryo lance)
  - citadel_turret.png (40x36 -> Stage 6 Omega Citadel flanking reactor turret)
"""
from __future__ import annotations

import os
from PIL import Image, ImageDraw

OUT_DIR = os.path.join("public", "assets", "sprites")


def build_shockwave_strip() -> Image.Image:
    # 2 frames of 28x24 = 56x24
    strip = Image.new("RGBA", (56, 24), (0, 0, 0, 0))
    for f in range(2):
        im = Image.new("RGBA", (28, 24), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        lift = 0 if f == 0 else -1
        # Outer dark silhouette crescent wave (facing left)
        d.polygon(
            [(2, 23), (8, 9 + lift), (18, 3 + lift), (25, 6 + lift), (21, 14), (26, 23)],
            fill=(16, 12, 18, 255),
        )
        # Fiery crimson-orange body
        d.polygon(
            [(4, 22), (9, 10 + lift), (17, 5 + lift), (23, 7 + lift), (19, 15), (24, 22)],
            fill=(235, 72, 28, 255),
        )
        # Bright amber-gold crest
        d.polygon(
            [(6, 21), (10, 12 + lift), (17, 7 + lift), (20, 9 + lift), (16, 16), (20, 21)],
            fill=(253, 186, 48, 255),
        )
        # White-hot leading edge
        d.line([(8, 19), (11, 12 + lift), (16, 8 + lift)], fill=(255, 250, 210, 255), width=2)
        # Trailing ground sparks
        d.rectangle([22, 19 - f * 2, 24, 21 - f * 2], fill=(255, 224, 102, 255))
        d.rectangle([25, 16 + f * 2, 26, 17 + f * 2], fill=(255, 130, 50, 255))
        strip.paste(im, (f * 28, 0))
    return strip


def build_parry_core_strip() -> Image.Image:
    # 2 frames of 20x20 = 40x20 — unmistakable cyan/gold parryable energy orb
    strip = Image.new("RGBA", (40, 20), (0, 0, 0, 0))
    for f in range(2):
        im = Image.new("RGBA", (20, 20), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        # Dark rim
        d.ellipse([2, 2, 17, 17], fill=(10, 18, 28, 255))
        # Electric cyan outer ring
        d.ellipse([3, 3, 16, 16], fill=(34, 211, 238, 255))
        # Gold inner ring
        d.ellipse([5, 5, 14, 14], fill=(253, 224, 71, 255))
        # White-hot center
        d.ellipse([7, 7, 12, 12], fill=(255, 255, 255, 255))
        # Rotating diamond/cross flare pixels
        if f == 0:
            for x, y in ((9, 0), (10, 0), (9, 19), (10, 19), (0, 9), (0, 10), (19, 9), (19, 10)):
                d.point((x, y), fill=(165, 243, 252, 255))
        else:
            for x, y in ((3, 3), (16, 3), (3, 16), (16, 16)):
                d.rectangle([x, y, x + 1, y + 1], fill=(254, 240, 138, 255))
        strip.paste(im, (f * 20, 0))
    return strip


def build_mortar() -> Image.Image:
    # 16x16 armored molten artillery shell
    im = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.ellipse([2, 2, 13, 13], fill=(12, 12, 16, 255))
    d.ellipse([3, 3, 12, 12], fill=(78, 52, 46, 255))
    # Armored rim + glowing molten core
    d.arc([3, 3, 12, 12], 180, 360, fill=(148, 120, 110, 255))
    d.ellipse([5, 5, 10, 10], fill=(249, 115, 22, 255))
    d.ellipse([6, 6, 9, 9], fill=(254, 220, 95, 255))
    d.point((7, 7), fill=(255, 255, 255, 255))
    # Fin studs
    d.rectangle([2, 7, 3, 8], fill=(255, 140, 50, 255))
    d.rectangle([12, 7, 13, 8], fill=(255, 140, 50, 255))
    return im


def build_ice_shard() -> Image.Image:
    # 18x12 crystalline cyan cryo lance (pointing left)
    im = Image.new("RGBA", (18, 12), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.polygon([(0, 6), (6, 1), (16, 3), (14, 6), (16, 9), (6, 11)], fill=(12, 24, 38, 255))
    d.polygon([(2, 6), (7, 2), (15, 4), (13, 6), (15, 8), (7, 10)], fill=(56, 189, 248, 255))
    d.polygon([(3, 6), (8, 3), (13, 5), (8, 6)], fill=(186, 230, 253, 255))
    d.line([(3, 6), (11, 6)], fill=(255, 255, 255, 255))
    return im


def build_citadel_turret() -> Image.Image:
    # 40x36 Stage 6 Omega Citadel flanking reactor turret
    im = Image.new("RGBA", (40, 36), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # Dark armored outline
    d.rectangle([4, 6, 35, 34], fill=(14, 10, 16, 255))
    # Armored base pedestal
    d.rectangle([6, 24, 33, 33], fill=(79, 46, 58, 255))
    d.rectangle([8, 25, 31, 27], fill=(138, 78, 96, 255))
    d.rectangle([6, 31, 33, 33], fill=(46, 24, 32, 255))
    # Turret housing + gold trim
    d.rectangle([8, 8, 31, 24], fill=(64, 34, 46, 255))
    d.rectangle([9, 8, 30, 10], fill=(253, 224, 71, 255))
    d.rectangle([10, 11, 29, 22], fill=(99, 52, 68, 255))
    # Twin left-facing cannon barrels
    for by in (12, 18):
        d.rectangle([1, by, 10, by + 3], fill=(14, 10, 16, 255))
        d.rectangle([2, by + 1, 10, by + 2], fill=(180, 195, 215, 255))
        d.point((2, by + 1), fill=(255, 224, 71, 255))
    # Glowing crimson-gold reactor eye
    d.ellipse([16, 12, 25, 21], fill=(20, 10, 16, 255))
    d.ellipse([17, 13, 24, 20], fill=(255, 77, 46, 255))
    d.ellipse([19, 15, 22, 18], fill=(253, 224, 71, 255))
    d.point((20, 16), fill=(255, 255, 255, 255))
    # Side rivets
    for ry in (12, 20):
        d.point((28, ry), fill=(253, 224, 71, 255))
    return im


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    outputs = [
        ("fx_shockwave.png", build_shockwave_strip(), (56, 24)),
        ("fx_parry_core.png", build_parry_core_strip(), (40, 20)),
        ("fx_mortar.png", build_mortar(), (16, 16)),
        ("fx_ice_shard.png", build_ice_shard(), (18, 12)),
        ("citadel_turret.png", build_citadel_turret(), (40, 36)),
    ]
    for name, im, expected in outputs:
        assert im.size == expected, f"{name}: got {im.size}, expected {expected}"
        path = os.path.join(OUT_DIR, name)
        im.save(path)
        print(f"Wrote {path} ({im.size[0]}x{im.size[1]})")


if __name__ == "__main__":
    main()
