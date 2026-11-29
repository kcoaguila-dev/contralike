#!/usr/bin/env python3
"""
Generate pixel-locked 4-frame action/attack (*_anim.png) and 4-frame death/explosion
(*_death.png) horizontal sprite strips from the canonical base sprites in
public/assets/sprites/.

Every frame preserves exact nearest-neighbor 16-bit pixel art fidelity and the
canonical sprite's silhouette & palette, while adding distinct motion, telegraph,
active-attack, and pixel-explosion breakup frames.

Usage:
  python3 scripts/build_enemy_strips.py
"""
from __future__ import annotations

import math
import os
import random
from PIL import Image, ImageDraw
import numpy as np

SPRITE_DIR = os.path.join("public", "assets", "sprites")

# (sprite_key, kind_category, accent_rgb, muzzle_xy_frac)
# muzzle_xy_frac is (fx, fy) in normalized [0..1] sprite coords facing LEFT (default enemy facing)
ENTITIES: list[tuple[str, str, tuple[int, int, int], tuple[float, float]]] = [
    ("runner",         "biped",   (255, 160, 60),  (0.18, 0.45)),
    ("rifleman",       "biped",   (255, 224, 102), (0.12, 0.42)),
    ("turret",         "turret",  (255, 80, 90),   (0.12, 0.36)),
    ("sniper",         "biped",   (255, 45, 75),   (0.10, 0.38)),
    ("shield_trooper", "heavy",   (96, 200, 255),  (0.16, 0.44)),
    ("jetpack_drone",  "aerial",  (255, 180, 60),  (0.50, 0.85)),
    ("flamethrower",   "heavy",   (255, 115, 35),  (0.10, 0.44)),
    ("miniboss",       "boss",    (255, 130, 50),  (0.14, 0.42)),
    ("boss",           "boss",    (255, 77, 46),   (0.15, 0.42)),
    ("boss_2",         "boss",    (251, 191, 36),  (0.12, 0.45)),
    ("boss_3",         "aerial",  (56, 189, 248),  (0.18, 0.45)),
    ("boss_4",         "boss",    (249, 115, 22),  (0.14, 0.40)),
    ("boss_5",         "boss",    (232, 121, 249), (0.16, 0.38)),
    ("boss_6",         "boss",    (253, 224, 71),  (0.14, 0.42)),
]


def shift_region(arr: np.ndarray, y0: int, y1: int, dx: int, dy: int) -> np.ndarray:
    """Shift a horizontal band [y0:y1] by (dx, dy) with transparent fill."""
    h, w, _ = arr.shape
    out = arr.copy()
    band = arr[y0:y1, :, :].copy()
    out[y0:y1, :, :] = 0
    for y in range(y0, y1):
        ny = y + dy
        if 0 <= ny < h:
            src_y = y - y0
            if dx >= 0:
                if w - dx > 0:
                    out[ny, dx:w] = np.where(
                        band[src_y, : w - dx, 3:4] > 0,
                        band[src_y, : w - dx],
                        out[ny, dx:w],
                    )
            else:
                adx = -dx
                if w - adx > 0:
                    out[ny, : w - adx] = np.where(
                        band[src_y, adx:w, 3:4] > 0,
                        band[src_y, adx:w],
                        out[ny, : w - adx],
                    )
    return out


def translate_whole(arr: np.ndarray, dx: int, dy: int) -> np.ndarray:
    h, w, _ = arr.shape
    out = np.zeros_like(arr)
    for y in range(h):
        ny = y + dy
        if not (0 <= ny < h):
            continue
        if dx >= 0:
            if w - dx > 0:
                out[ny, dx:w] = arr[y, : w - dx]
        else:
            adx = -dx
            if w - adx > 0:
                out[ny, : w - adx] = arr[y, adx:w]
    return out


def add_edge_glow(arr: np.ndarray, rgb: tuple[int, int, int], strength: float = 0.55) -> np.ndarray:
    """Tint opaque edge pixels slightly toward accent color for charge/telegraph read."""
    out = arr.copy().astype(np.float32)
    alpha = arr[:, :, 3] > 20
    # Erode alpha by 1px to find rim
    padded = np.pad(alpha, 1, mode="constant", constant_values=False)
    interior = (
        padded[:-2, 1:-1]
        & padded[2:, 1:-1]
        & padded[1:-1, :-2]
        & padded[1:-1, 2:]
    )
    rim = alpha & (~interior)
    for c in range(3):
        out[:, :, c] = np.where(rim, out[:, :, c] * (1.0 - strength) + rgb[c] * strength, out[:, :, c])
    return out.clip(0, 255).astype(np.uint8)


def draw_pixel_burst(im: Image.Image, cx: int, cy: int, radius: int, core_rgb: tuple[int, int, int], outer_rgb: tuple[int, int, int]) -> None:
    """Draw a crisp 16-bit pixel muzzle flash / energy flare."""
    px = im.load()
    w, h = im.size
    for y in range(max(0, cy - radius - 1), min(h, cy + radius + 2)):
        for x in range(max(0, cx - radius - 1), min(w, cx + radius + 2)):
            dx, dy = x - cx, y - cy
            dist = math.hypot(dx, dy)
            # Cross-star arcade muzzle flash shape
            on_cross = (abs(dx) <= max(1, radius // 3) and abs(dy) <= radius) or (abs(dy) <= max(1, radius // 3) and abs(dx) <= radius)
            if dist <= max(1.2, radius * 0.45):
                px[x, y] = (255, 255, 255, 255)
            elif dist <= radius * 0.75 or on_cross:
                px[x, y] = (core_rgb[0], core_rgb[1], core_rgb[2], 255)
            elif dist <= radius:
                px[x, y] = (outer_rgb[0], outer_rgb[1], outer_rgb[2], 210)


def build_anim_strip(base: Image.Image, kind: str, accent: tuple[int, int, int], muzzle_frac: tuple[float, float]) -> Image.Image:
    w, h = base.size
    arr = np.array(base.convert("RGBA"))
    mx = int(round(w * muzzle_frac[0]))
    my = int(round(h * muzzle_frac[1]))
    is_large = w >= 70
    flash_r = 7 if is_large else 4

    # Frame 0: Canonical base stance
    f0 = base.copy()

    # Frame 1: Move / Ready cycle
    if kind == "aerial":
        f1_arr = translate_whole(arr, 0, -2)
        f1 = Image.fromarray(f1_arr, "RGBA").copy()
        # Thruster exhaust pixels underneath
        draw_pixel_burst(f1, w // 2, min(h - 2, int(h * 0.88)), max(2, flash_r - 2), accent, (255, 240, 180))
    elif kind == "turret":
        f1_arr = shift_region(arr, 0, int(h * 0.65), -1, 0)
        f1 = Image.fromarray(f1_arr, "RGBA").copy()
    elif kind == "boss":
        # Heavy piston/chassis breathe down 1px + upper body shift
        f1_arr = shift_region(arr, 0, int(h * 0.72), 0, 1)
        f1 = Image.fromarray(f1_arr, "RGBA").copy()
    else:
        # Biped / heavy stride: upper body bobs -1px, legs shift +1px
        f1_arr = shift_region(arr, 0, int(h * 0.62), 0, -1)
        f1_arr = shift_region(f1_arr, int(h * 0.62), h, 1, 0)
        f1 = Image.fromarray(f1_arr, "RGBA").copy()

    # Frame 2: Telegraph / Wind-up pose (charge rim + slight lean back)
    lean = 2 if is_large else 1
    f2_arr = shift_region(arr, 0, int(h * 0.70), lean, -1 if kind == "aerial" else 0)
    f2_arr = add_edge_glow(f2_arr, accent, 0.58)
    f2 = Image.fromarray(f2_arr, "RGBA").copy()
    # Small charge spark at weapon muzzle
    draw_pixel_burst(f2, mx, my, max(2, flash_r - 2), accent, (255, 255, 255))

    # Frame 3: Active Attack / Recoil pose (kick back + bright muzzle flash)
    kick = 3 if is_large else 2
    f3_arr = shift_region(arr, 0, int(h * 0.75), kick, 0)
    f3_arr = add_edge_glow(f3_arr, (255, 245, 200), 0.35)
    f3 = Image.fromarray(f3_arr, "RGBA").copy()
    draw_pixel_burst(f3, max(2, mx - 1), my, flash_r, (255, 245, 160), accent)

    strip = Image.new("RGBA", (w * 4, h), (0, 0, 0, 0))
    for idx, frame in enumerate((f0, f1, f2, f3)):
        strip.paste(frame, (idx * w, 0))
    return strip


def build_death_strip(base: Image.Image, accent: tuple[int, int, int], seed: int) -> Image.Image:
    rng = random.Random(seed)
    w, h = base.size
    arr = np.array(base.convert("RGBA"))
    cx, cy = w // 2, h // 2
    is_large = w >= 70
    alpha_mask = arr[:, :, 3] > 20

    # Collect opaque pixel coordinates for fragmentation
    ys, xs = np.where(alpha_mask)
    strip = Image.new("RGBA", (w * 4, h), (0, 0, 0, 0))

    # Frame 0: White-hot impact flash + glowing fracture seams
    f0 = arr.copy().astype(np.float32)
    f0[:, :, :3] = np.where(alpha_mask[:, :, None], f0[:, :, :3] * 0.45 + np.array([255, 220, 140]) * 0.55, 0)
    f0_im = Image.fromarray(f0.clip(0, 255).astype(np.uint8), "RGBA").copy()
    d0 = ImageDraw.Draw(f0_im)
    # Crack lines radiating from center
    for angle_deg in (25, 135, 210, 315):
        rad = math.radians(angle_deg)
        length = int(min(w, h) * 0.38)
        d0.line(
            [(cx, cy), (int(cx + math.cos(rad) * length), int(cy + math.sin(rad) * length))],
            fill=(255, 255, 255, 255),
            width=2 if is_large else 1,
        )
    draw_pixel_burst(f0_im, cx, cy, 8 if is_large else 4, (255, 255, 220), accent)
    strip.paste(f0_im, (0, 0))

    # Frame 1: Fragmenting armor chunks + expanding fireball
    f1_arr = np.zeros_like(arr)
    block = 6 if is_large else 3
    for by in range(0, h, block):
        for bx in range(0, w, block):
            patch = arr[by : by + block, bx : bx + block]
            if np.count_nonzero(patch[:, :, 3] > 20) == 0:
                continue
            vx = (bx + block / 2 - cx) * 0.22 + rng.uniform(-1.5, 1.5)
            vy = (by + block / 2 - cy) * 0.22 - 1.2 + rng.uniform(-1.5, 1.5)
            nx = int(round(bx + vx))
            ny = int(round(by + vy))
            for py in range(patch.shape[0]):
                for px in range(patch.shape[1]):
                    if patch[py, px, 3] > 20:
                        tx, ty = nx + px, ny + py
                        if 0 <= tx < w and 0 <= ty < h:
                            # Scorch fragment slightly
                            f1_arr[ty, tx, 0] = min(255, int(patch[py, px, 0] * 0.7 + 80))
                            f1_arr[ty, tx, 1] = min(255, int(patch[py, px, 1] * 0.5 + 35))
                            f1_arr[ty, tx, 2] = int(patch[py, px, 2] * 0.4)
                            f1_arr[ty, tx, 3] = 255
    f1_im = Image.fromarray(f1_arr, "RGBA").copy()
    d1 = ImageDraw.Draw(f1_im)
    r1 = int(min(w, h) * 0.34)
    d1.ellipse([cx - r1, cy - r1, cx + r1, cy + r1], fill=(255, 110, 30, 235))
    r1_in = int(r1 * 0.62)
    d1.ellipse([cx - r1_in, cy - r1_in, cx + r1_in, cy + r1_in], fill=(255, 240, 140, 255))
    if is_large:
        for ox, oy, sr in ((-24, -18, 14), (26, -10, 12), (-16, 22, 13), (20, 20, 15)):
            d1.ellipse([cx + ox - sr, cy + oy - sr, cx + ox + sr, cy + oy + sr], fill=(255, 140, 40, 225))
            d1.ellipse([cx + ox - sr // 2, cy + oy - sr // 2, cx + ox + sr // 2, cy + oy + sr // 2], fill=(255, 250, 180, 255))
    strip.paste(f1_im, (w, 0))

    # Frame 2: Peak blast ring, dark smoke clouds, flying embers
    f2_im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d2 = ImageDraw.Draw(f2_im)
    puffs = 10 if is_large else 6
    for _ in range(puffs):
        ang = rng.uniform(0, math.tau)
        dist = rng.uniform(min(w, h) * 0.12, min(w, h) * 0.36)
        pr = rng.randint(8, 18) if is_large else rng.randint(4, 7)
        px = int(cx + math.cos(ang) * dist)
        py = int(cy + math.sin(ang) * dist)
        col = rng.choice([(68, 52, 58, 220), (96, 62, 52, 225), (235, 92, 34, 230)])
        d2.ellipse([px - pr, py - pr, px + pr, py + pr], fill=col)
    # Hot core sparks
    for _ in range(18 if is_large else 9):
        sx = rng.randint(2, w - 3)
        sy = rng.randint(2, h - 3)
        sz = 2 if is_large else 1
        d2.rectangle([sx, sy, sx + sz, sy + sz], fill=(255, 235, 130, 255))
    strip.paste(f2_im, (w * 2, 0))

    # Frame 3: Dissipating smoke puffs + fading embers
    f3_im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d3 = ImageDraw.Draw(f3_im)
    for _ in range(7 if is_large else 4):
        ang = rng.uniform(0, math.tau)
        dist = rng.uniform(min(w, h) * 0.16, min(w, h) * 0.38)
        pr = rng.randint(6, 13) if is_large else rng.randint(3, 5)
        px = int(cx + math.cos(ang) * dist)
        py = int(cy + math.sin(ang) * dist - 3)
        d3.ellipse([px - pr, py - pr, px + pr, py + pr], fill=(75, 68, 76, 135))
    for _ in range(10 if is_large else 5):
        sx = rng.randint(3, w - 4)
        sy = rng.randint(3, h - 4)
        d3.rectangle([sx, sy, sx + 1, sy + 1], fill=(accent[0], accent[1], accent[2], 190))
    strip.paste(f3_im, (w * 3, 0))

    return strip


def main() -> None:
    count = 0
    for idx, (key, kind, accent, muzzle_frac) in enumerate(ENTITIES):
        src_path = os.path.join(SPRITE_DIR, f"{key}.png")
        if not os.path.exists(src_path):
            print(f"[SKIP] Missing {src_path}")
            continue
        base = Image.open(src_path).convert("RGBA")
        anim = build_anim_strip(base, kind, accent, muzzle_frac)
        death = build_death_strip(base, accent, seed=1000 + idx * 37)
        anim_path = os.path.join(SPRITE_DIR, f"{key}_anim.png")
        death_path = os.path.join(SPRITE_DIR, f"{key}_death.png")
        anim.save(anim_path)
        death.save(death_path)
        count += 2
        print(f"Wrote {anim_path} ({anim.size[0]}x{anim.size[1]}) & {death_path} ({death.size[0]}x{death.size[1]})")
    print(f"Done: generated {count} multi-frame enemy/boss strips.")


if __name__ == "__main__":
    main()
