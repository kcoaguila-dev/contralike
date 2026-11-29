#!/usr/bin/env python3
"""
Generate bespoke 16-bit neo-arcade pixel-art biome parallax layers and 32x32
tileset atlases for all 6 stages of Contralike ("Steel Run").

Outputs to public/assets/biomes/:
  - bg_far_s{1..6}.png  (480x270 seamless horizontal tile, rendered at 2x nearest)
  - bg_mid_s{1..6}.png  (480x270 seamless horizontal transparent mid-ground, 2x nearest)
  - tiles_s{1..6}.png   (128x64 atlas: 4x2 grid of 32x32 tiles)
      (0,0) groundTop   (1,0) groundFill   (2,0) oneWay   (3,0) moving
      (0,1) crumble     (1,1) crate

Usage:
  python3 scripts/build_biome_assets.py
"""
from __future__ import annotations

import math
import os
import random
from PIL import Image, ImageDraw

OUT_DIR = os.path.join("public", "assets", "biomes")
W, H = 480, 270


def lerp_rgb(a: tuple[int, int, int], b: tuple[int, int, int], t: float) -> tuple[int, int, int]:
    t = max(0.0, min(1.0, t))
    return (
        int(round(a[0] + (b[0] - a[0]) * t)),
        int(round(a[1] + (b[1] - a[1]) * t)),
        int(round(a[2] + (b[2] - a[2]) * t)),
    )


def draw_dither_sky(im: Image.Image, top_rgb: tuple[int, int, int], bot_rgb: tuple[int, int, int], bands: int = 8) -> None:
    """Crisp 16-bit banded Bayer-dithered sky gradient."""
    px = im.load()
    for y in range(H):
        t = y / max(1, H - 1)
        scaled = t * (bands - 1)
        b0 = int(scaled)
        b1 = min(bands - 1, b0 + 1)
        frac = scaled - b0
        c0 = lerp_rgb(top_rgb, bot_rgb, b0 / (bands - 1))
        c1 = lerp_rgb(top_rgb, bot_rgb, b1 / (bands - 1))
        for x in range(W):
            thresh = ((x & 1) * 2 + (y & 1)) / 4.0
            col = c1 if frac > thresh + 0.15 else c0
            px[x, y] = (col[0], col[1], col[2], 255)


def build_bg_far(stage_id: int) -> Image.Image:
    im = Image.new("RGBA", (W, H), (0, 0, 0, 255))
    d = ImageDraw.Draw(im)
    rng = random.Random(stage_id * 997)

    if stage_id == 1:
        # Stage 1: Crimson Dockyard — rainy harbor night, cranes, freighter, red beacons
        draw_dither_sky(im, (14, 19, 30), (30, 42, 60), bands=7)
        # Water horizon
        d.rectangle([0, 215, W, H], fill=(16, 24, 38, 255))
        for y in range(218, H, 4):
            for x in range((y * 7) % 24, W, 28):
                d.rectangle([x, y, x + 10, y], fill=(38, 56, 78, 255))
        # Distant harbor skyline + warehouses
        for x in range(0, W, 40):
            bh = rng.randint(28, 62)
            d.rectangle([x, 215 - bh, x + 36, 215], fill=(22, 31, 46, 255))
            # Lit warehouse windows
            for wy in range(215 - bh + 6, 210, 8):
                for wx in range(x + 4, x + 32, 7):
                    if rng.random() < 0.35:
                        d.rectangle([wx, wy, wx + 3, wy + 2], fill=(215, 165, 85, 255))
        # Distant dockyard cranes
        for cx in (70, 230, 385):
            d.rectangle([cx, 95, cx + 6, 215], fill=(26, 36, 52, 255))
            d.rectangle([cx - 28, 95, cx + 62, 100], fill=(26, 36, 52, 255))
            d.line([(cx + 3, 95), (cx + 56, 100)], fill=(36, 48, 68, 255))
            # Crimson aviation warning light + water reflection
            d.rectangle([cx + 2, 91, cx + 4, 93], fill=(255, 68, 58, 255))
            d.rectangle([cx + 2, 224, cx + 4, 226], fill=(190, 48, 42, 255))

    elif stage_id == 2:
        # Stage 2: Orbital Freightline — deep space, curved planet limb, orbital ring
        draw_dither_sky(im, (9, 12, 26), (20, 28, 56), bands=6)
        # Starfield
        for _ in range(110):
            sx, sy = rng.randint(0, W - 1), rng.randint(0, 175)
            col = rng.choice([(220, 235, 255, 255), (160, 185, 240, 255), (255, 230, 180, 255)])
            d.point((sx, sy), fill=col)
            if rng.random() < 0.14:
                d.rectangle([sx - 1, sy, sx + 1, sy], fill=col)
        # Curved planet horizon at bottom
        for x in range(W):
            arc = int(26 * math.sin((x / W) * math.pi))
            py = 228 - arc
            d.line([(x, py), (x, H)], fill=(24, 38, 72, 255))
            d.line([(x, py - 3), (x, py)], fill=(96, 165, 250, 255))
            d.point((x, py - 4), fill=(165, 210, 255, 255))
        # Distant orbital ring megastructure & solar arrays
        d.rectangle([0, 124, W, 130], fill=(28, 38, 72, 255))
        d.rectangle([0, 126, W, 127], fill=(72, 98, 155, 255))
        for rx in range(20, W, 96):
            d.rectangle([rx, 92, rx + 18, 162], fill=(24, 33, 64, 255))
            d.rectangle([rx + 4, 96, rx + 14, 158], fill=(38, 54, 102, 255))
            d.rectangle([rx + 7, 88, rx + 10, 90], fill=(251, 191, 36, 255))

    elif stage_id == 3:
        # Stage 3: Sub-Zero Relay — aurora borealis, glacial peaks, radar domes
        draw_dither_sky(im, (10, 22, 32), (24, 48, 64), bands=7)
        # Aurora borealis bands
        for x in range(W):
            ay1 = int(52 + 16 * math.sin(x * math.tau / W) + 8 * math.cos(x * math.tau * 2 / W))
            d.line([(x, ay1), (x, ay1 + 14)], fill=(45, 195, 190, 255))
            d.line([(x, ay1 + 14), (x, ay1 + 22)], fill=(32, 125, 145, 255))
            if (x % 3) == 0:
                d.line([(x, ay1 - 5), (x, ay1)], fill=(120, 240, 225, 255))
        # Jagged snow-capped mountains (seamless)
        peaks = [(0, 190), (55, 125), (115, 178), (185, 110), (250, 170), (320, 118), (390, 175), (440, 132), (W, 190)]
        d.polygon(peaks + [(W, H), (0, H)], fill=(23, 44, 58, 255))
        # Snow ridge highlights
        for i in range(len(peaks) - 1):
            x0, y0 = peaks[i]
            x1, y1 = peaks[i + 1]
            if y1 < y0:
                d.line([(x0, y0), (x1, y1)], fill=(175, 225, 245, 255), width=2)
                d.line([(x1, y1), (x1 + 12, y1 + 14)], fill=(210, 242, 255, 255), width=2)
        # Distant radar relay domes
        for dx in (96, 336):
            d.pieslice([dx - 16, 174, dx + 16, 206], 180, 360, fill=(42, 68, 84, 255))
            d.rectangle([dx - 18, 190, dx + 18, 215], fill=(32, 52, 66, 255))
            d.rectangle([dx - 2, 168, dx + 2, 174], fill=(56, 189, 248, 255))

    elif stage_id == 4:
        # Stage 4: Slag Foundry — volcanic cavern, magma falls, blast furnaces
        draw_dither_sky(im, (24, 14, 14), (62, 26, 18), bands=7)
        # Glowing molten lake at bottom
        d.rectangle([0, 222, W, H], fill=(190, 58, 16, 255))
        for y in range(224, H, 4):
            for x in range((y * 5) % 20, W, 24):
                d.rectangle([x, y, x + 12, y + 1], fill=(251, 165, 42, 255))
        # Massive furnace pillars + magma waterfalls
        for fx in (30, 150, 270, 390):
            d.rectangle([fx, 40, fx + 54, 222], fill=(42, 24, 20, 255))
            d.rectangle([fx + 8, 56, fx + 46, 222], fill=(32, 18, 16, 255))
            # Glowing vents
            for vy in (72, 112, 152):
                d.rectangle([fx + 14, vy, fx + 40, vy + 8], fill=(245, 115, 22, 255))
                d.rectangle([fx + 18, vy + 2, fx + 36, vy + 6], fill=(254, 220, 95, 255))
        # Magma waterfalls between pillars
        for mx in (106, 346):
            d.rectangle([mx, 85, mx + 18, 224], fill=(234, 88, 18, 255))
            d.rectangle([mx + 5, 85, mx + 13, 224], fill=(253, 195, 58, 255))
            d.rectangle([mx + 8, 85, mx + 10, 224], fill=(255, 245, 175, 255))

    elif stage_id == 5:
        # Stage 5: Neon Spire Ascent — cyberpunk skyline, spires, neon billboards
        draw_dither_sky(im, (18, 11, 32), (44, 24, 72), bands=7)
        # Searchlight beams
        for bx in (90, 260, 410):
            d.polygon([(bx, 240), (bx - 42, 0), (bx - 18, 0)], fill=(64, 34, 98, 255))
        # Dense cyberpunk skyscraper silhouettes
        x = 0
        while x < W:
            bw = rng.choice([26, 34, 42, 50])
            bh = rng.randint(95, 205)
            d.rectangle([x, H - bh, x + bw - 2, H], fill=(28, 18, 48, 255))
            # Antenna spire
            if bh > 150:
                d.line([(x + bw // 2, H - bh - 26), (x + bw // 2, H - bh)], fill=(70, 46, 110, 255))
                d.point((x + bw // 2, H - bh - 27), fill=(240, 120, 250, 255))
            # Lit window grid
            for wy in range(H - bh + 8, H - 18, 7):
                for wx in range(x + 4, x + bw - 6, 6):
                    if rng.random() < 0.42:
                        col = rng.choice([(232, 121, 249, 255), (56, 189, 248, 255), (250, 220, 120, 255)])
                        d.rectangle([wx, wy, wx + 2, wy + 3], fill=col)
            x += bw

    else:
        # Stage 6: Aegis Core — monumental crimson/gold reactor chamber
        draw_dither_sky(im, (22, 10, 18), (54, 20, 32), bands=7)
        # Concentric reactor energy rings centered in tile
        cx, cy = W // 2, 132
        for r, col in ((108, (76, 26, 42, 255)), (84, (118, 34, 52, 255)), (60, (180, 52, 46, 255)), (36, (245, 165, 42, 255)), (18, (254, 240, 138, 255))):
            d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=col, width=4)
        # Horizontal plasma conduits
        for py in (56, 130, 204):
            d.rectangle([0, py, W, py + 6], fill=(42, 18, 28, 255))
            d.rectangle([0, py + 2, W, py + 3], fill=(245, 92, 58, 255))
        # Flanking armored monolith pylons
        for px in (18, 126, 318, 426):
            d.rectangle([px, 0, px + 36, H], fill=(34, 16, 24, 255))
            d.rectangle([px + 14, 0, px + 22, H], fill=(56, 26, 38, 255))
            for gy in range(20, H, 28):
                d.rectangle([px + 15, gy, px + 21, gy + 6], fill=(253, 224, 71, 255))

    return im


def build_bg_mid(stage_id: int) -> Image.Image:
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)

    if stage_id == 1:
        # Harbor truss girders + stacked containers + hanging hooks
        c_dark, c_mid, c_hi = (28, 39, 56, 255), (42, 56, 78, 255), (159, 216, 232, 255)
        d.rectangle([0, 28, W, 34], fill=c_dark)
        for gx in range(0, W, 60):
            d.line([(gx, 34), (gx + 30, 52)], fill=c_mid, width=2)
            d.line([(gx + 30, 52), (gx + 60, 34)], fill=c_mid, width=2)
        for sx in (30, 190, 350):
            d.rectangle([sx, 165, sx + 92, 240], fill=c_dark)
            d.rectangle([sx + 2, 167, sx + 90, 171], fill=c_mid)
            for rx in range(sx + 8, sx + 88, 12):
                d.line([(rx, 172), (rx, 238)], fill=(20, 28, 42, 255))
            d.rectangle([sx + 40, 34, sx + 42, 92], fill=c_mid)
            d.rectangle([sx + 35, 92, sx + 47, 100], fill=c_hi)

    elif stage_id == 2:
        # Orbital rail viaducts + coupled freight car silhouettes + beacons
        c_dark, c_mid, c_hi = (32, 43, 76, 255), (52, 68, 114, 255), (251, 191, 36, 255)
        d.rectangle([0, 188, W, 200], fill=c_dark)
        d.rectangle([0, 188, W, 191], fill=c_mid)
        for vx in range(20, W, 80):
            d.rectangle([vx, 200, vx + 16, H], fill=c_dark)
            d.line([(vx + 16, 202), (vx + 48, 234)], fill=c_mid, width=2)
        # Freight cars on background track
        for fx in (36, 176, 316):
            d.rectangle([fx, 148, fx + 114, 186], fill=c_dark)
            d.rectangle([fx + 6, 154, fx + 108, 160], fill=c_mid)
            d.rectangle([fx + 102, 156, fx + 106, 159], fill=c_hi)
            # Coupler
            d.rectangle([fx + 114, 172, fx + 140, 178], fill=c_mid)

    elif stage_id == 3:
        # Frosted steel relay towers + hanging cables + icicles
        c_dark, c_mid, c_ice = (29, 54, 68, 255), (54, 90, 110, 255), (186, 230, 253, 255)
        for tx in (52, 212, 372):
            d.rectangle([tx, 74, tx + 24, H], fill=c_dark)
            for ty in range(82, 240, 20):
                d.line([(tx, ty), (tx + 24, ty + 18)], fill=c_mid, width=2)
                d.line([(tx + 24, ty), (tx, ty + 18)], fill=c_mid, width=2)
            # Dish & beacon
            d.pieslice([tx - 10, 56, tx + 34, 86], 180, 360, fill=c_mid)
            d.rectangle([tx + 10, 48, tx + 14, 56], fill=(56, 189, 248, 255))
            # Snow cap on crossbar
            d.rectangle([tx - 4, 72, tx + 28, 76], fill=c_ice)
        # Catenary power cable across towers with icicles
        for x in range(W):
            sag = int(16 * abs(math.sin((x - 64) * math.pi / 160)))
            cy = 96 + sag
            d.point((x, cy), fill=c_mid)
            if x % 14 == 0:
                d.line([(x, cy + 1), (x, cy + 6 + (x % 5))], fill=c_ice)

    elif stage_id == 4:
        # Overhead molten slag troughs, chains, and foundry vats
        c_dark, c_mid, c_glow = (54, 30, 24, 255), (82, 46, 36, 255), (251, 146, 60, 255)
        d.rectangle([0, 34, W, 48], fill=c_dark)
        d.rectangle([0, 44, W, 47], fill=c_glow)
        for cx in range(40, W, 120):
            # Heavy foundry chains
            for cy in range(48, 175, 10):
                d.rectangle([cx, cy, cx + 4, cy + 6], outline=c_mid)
            # Crucible vat silhouette
            d.polygon([(cx - 18, 175), (cx + 22, 175), (cx + 14, 225), (cx - 10, 225)], fill=c_dark)
            d.rectangle([cx - 14, 175, cx + 18, 179], fill=c_glow)

    elif stage_id == 5:
        # Elevated neon monorail + holographic signage frames + spire buttresses
        c_dark, c_mid = (38, 22, 62, 255), (66, 38, 104, 255)
        d.rectangle([0, 172, W, 184], fill=c_dark)
        d.rectangle([0, 172, W, 174], fill=(232, 121, 249, 255))
        for px in (44, 204, 364):
            d.rectangle([px, 90, px + 26, H], fill=c_dark)
            d.rectangle([px + 10, 90, px + 16, H], fill=c_mid)
            # Neon sign board
            d.rectangle([px + 28, 106, px + 76, 140], fill=(24, 14, 42, 235), outline=(56, 189, 248, 255))
            d.rectangle([px + 34, 114, px + 70, 118], fill=(232, 121, 249, 255))
            d.rectangle([px + 34, 124, px + 62, 128], fill=(56, 189, 248, 255))

    else:
        # Stage 6: Armored reactor ribs & glowing plasma coils
        c_dark, c_mid, c_gold = (48, 22, 34, 255), (78, 36, 52, 255), (253, 224, 71, 255)
        for rx in range(0, W, 120):
            # Curved reactor rib
            d.polygon([(rx, 0), (rx + 28, 0), (rx + 46, 120), (rx + 28, H), (rx, H), (rx + 18, 120)], fill=c_dark)
            d.line([(rx + 28, 0), (rx + 46, 120), (rx + 28, H)], fill=c_mid, width=2)
            # Plasma coil pylon
            cx = rx + 76
            d.rectangle([cx, 64, cx + 16, 220], fill=c_dark)
            for cy in range(74, 210, 18):
                d.rectangle([cx - 3, cy, cx + 19, cy + 5], fill=(255, 77, 46, 255))
                d.rectangle([cx + 1, cy + 1, cx + 15, cy + 3], fill=c_gold)

    return im


def build_tileset(stage_id: int) -> Image.Image:
    # 128x64 atlas: 4x2 grid of 32x32 tiles
    atlas = Image.new("RGBA", (128, 64), (0, 0, 0, 0))
    d = ImageDraw.Draw(atlas)

    # Biome palette tuples: (solid_base, solid_dark, solid_hi, edge_solid, oneway_base, edge_oneway, accent)
    palettes: dict[int, tuple[tuple[int, int, int], ...]] = {
        1: ((57, 67, 79), (34, 41, 50), (84, 98, 114), (159, 216, 232), (61, 74, 92), (34, 211, 238), (255, 110, 64)),
        2: ((59, 66, 89), (35, 40, 58), (88, 99, 132), (165, 180, 252), (69, 79, 107), (96, 165, 250), (251, 191, 36)),
        3: ((59, 83, 97), (35, 52, 64), (96, 132, 152), (224, 242, 254), (71, 102, 120), (56, 189, 248), (186, 230, 253)),
        4: ((82, 57, 50), (48, 32, 28), (118, 82, 70), (253, 186, 116), (99, 69, 59), (249, 115, 22), (253, 224, 71)),
        5: ((69, 53, 92), (40, 30, 56), (104, 78, 138), (240, 171, 252), (85, 63, 115), (232, 121, 249), (56, 189, 248)),
        6: ((79, 46, 58), (46, 24, 32), (118, 68, 84), (253, 224, 71), (99, 57, 72), (255, 77, 46), (253, 224, 71)),
    }
    solid, dark, hi, edge_s, ow, edge_ow, accent = palettes[stage_id]

    # (0,0) groundTop (32x32)
    d.rectangle([0, 0, 31, 31], fill=solid)
    d.rectangle([0, 0, 31, 3], fill=edge_s)
    d.rectangle([0, 4, 31, 5], fill=dark)
    # Biome-specific top surface texture
    if stage_id == 3:
        # Snowdrift overhang & ice facets
        for x in range(0, 32, 8):
            d.rectangle([x, 4, x + 5, 6], fill=edge_s)
            d.polygon([(x + 2, 12), (x + 6, 18), (x + 2, 24)], fill=hi)
    elif stage_id == 4:
        # Scorched foundry plates with glowing slag seam
        d.rectangle([0, 14, 31, 15], fill=dark)
        d.rectangle([4, 15, 27, 15], fill=edge_ow)
        d.rectangle([15, 6, 16, 31], fill=dark)
    elif stage_id == 5:
        # Cyberpunk circuit traces
        d.rectangle([0, 14, 31, 15], fill=dark)
        d.line([(2, 10), (12, 10), (16, 14), (28, 14)], fill=accent)
        d.rectangle([28, 13, 30, 15], fill=edge_s)
    elif stage_id == 6:
        # Aegis armor bevels & gold studs
        d.rectangle([2, 8, 29, 27], outline=dark)
        d.rectangle([4, 10, 27, 25], outline=hi)
        for rx in (6, 24):
            d.rectangle([rx, 11, rx + 2, 13], fill=accent)
    else:
        # Industrial deckplate rivets & cross-ribs (Stages 1 & 2)
        d.line([(0, 6), (0, 31)], fill=dark)
        d.line([(16, 6), (16, 31)], fill=dark)
        for rx in (3, 12, 19, 28):
            d.rectangle([rx, 8, rx + 1, 9], fill=hi)
            d.rectangle([rx, 22, rx + 1, 23], fill=dark)
        if stage_id == 2:
            # Rail track bolts
            d.rectangle([0, 14, 31, 17], fill=dark)
            d.rectangle([0, 15, 31, 15], fill=accent)

    # (1,0) groundFill (32x32)
    ox = 32
    d.rectangle([ox, 0, ox + 31, 31], fill=dark)
    d.rectangle([ox + 2, 2, ox + 29, 29], fill=solid)
    d.line([(ox + 2, 2), (ox + 29, 29)], fill=dark, width=2)
    d.line([(ox + 29, 2), (ox + 2, 29)], fill=dark, width=2)
    d.rectangle([ox + 12, 12, ox + 19, 19], fill=hi, outline=dark)

    # (2,0) oneWay catwalk (32x14 inside 32x32 cell)
    ox = 64
    d.rectangle([ox, 0, ox + 31, 13], fill=ow)
    d.rectangle([ox, 0, ox + 31, 2], fill=edge_ow)
    d.rectangle([ox, 3, ox + 31, 4], fill=dark)
    d.rectangle([ox, 12, ox + 31, 13], fill=dark)
    # Grate slots / biome truss cutouts
    for gx in range(ox + 3, ox + 30, 6):
        d.rectangle([gx, 6, gx + 3, 10], fill=dark)
        d.rectangle([gx + 1, 6, gx + 2, 7], fill=hi)

    # (3,0) moving platform (32x14) — yellow/black hazard chevrons + thruster glow
    ox = 96
    d.rectangle([ox, 0, ox + 31, 13], fill=(42, 46, 56, 255))
    d.rectangle([ox, 0, ox + 31, 2], fill=(251, 191, 36, 255))
    for cx in range(0, 32, 8):
        d.polygon([(ox + cx, 3), (ox + cx + 4, 3), (ox + cx + 1, 10), (ox + cx - 3, 10)], fill=(245, 158, 11, 255))
    d.rectangle([ox, 11, ox + 31, 13], fill=(20, 24, 32, 255))
    d.rectangle([ox + 6, 12, ox + 12, 13], fill=(96, 220, 255, 255))
    d.rectangle([ox + 20, 12, ox + 26, 13], fill=(96, 220, 255, 255))

    # (0,1) crumble shaking platform (32x14 at y=32)
    oy = 32
    d.rectangle([0, oy, 31, oy + 13], fill=ow)
    d.rectangle([0, oy, 31, oy + 2], fill=(251, 191, 36, 255))
    # Jagged fracture cracks
    d.line([(6, oy + 2), (10, oy + 8), (8, oy + 13)], fill=(255, 77, 46, 255), width=2)
    d.line([(21, oy + 2), (18, oy + 7), (23, oy + 13)], fill=(255, 77, 46, 255), width=2)
    d.rectangle([0, oy + 12, 31, oy + 13], fill=dark)

    # (1,1) crate / solid cover obstacle (32x32 at x=32, y=32)
    ox, oy = 32, 32
    d.rectangle([ox, oy, ox + 31, oy + 31], fill=dark)
    d.rectangle([ox + 2, oy + 2, ox + 29, oy + 29], fill=solid)
    d.rectangle([ox + 2, oy + 2, ox + 29, oy + 4], fill=edge_s)
    d.rectangle([ox + 5, oy + 6, ox + 26, oy + 26], outline=dark, width=2)
    d.line([(ox + 6, oy + 7), (ox + 25, oy + 25)], fill=hi, width=2)
    d.rectangle([ox + 12, oy + 13, ox + 19, oy + 18], fill=accent)

    return atlas


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    for sid in range(1, 7):
        far = build_bg_far(sid)
        mid = build_bg_mid(sid)
        tiles = build_tileset(sid)
        p_far = os.path.join(OUT_DIR, f"bg_far_s{sid}.png")
        p_mid = os.path.join(OUT_DIR, f"bg_mid_s{sid}.png")
        p_til = os.path.join(OUT_DIR, f"tiles_s{sid}.png")
        far.save(p_far)
        mid.save(p_mid)
        tiles.save(p_til)
        print(f"Stage {sid}: wrote {p_far}, {p_mid}, {p_til}")
    print("Done: generated 18 biome parallax & tileset assets.")


if __name__ == "__main__":
    main()
