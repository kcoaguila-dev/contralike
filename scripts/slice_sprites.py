#!/usr/bin/env python3
"""
Chroma-key + sprite slicing for Contralike Gate 2.

Reads raw_assets/heroes.png and raw_assets/enemies.png (sprites on a #00FF00
chroma background), removes the green with greenness-ramp keying + despill,
detects each sprite as a connected component (merging detached fragments,
splitting touching sprites at their weakest column with a small gutter),
and exports nearest-neighbor PNGs at the game's visual footprints into
public/assets/sprites/, bottom-center anchored.

Base-orientation contract: every exported sprite FACES RIGHT (facing === 1);
the renderer mirrors with scale.x = facing. The boss mech in the source
sheet faces left, so it is flipped here.

Run: python3 scripts/slice_sprites.py
Requires: Pillow, NumPy.
"""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "raw_assets"
OUT = ROOT / "public" / "assets" / "sprites"

HERO_TARGETS = [("p1", 32, 48), ("p2", 32, 48)]
ENEMY_TARGETS = [
    ("runner", 30, 36),
    ("rifleman", 30, 44),
    ("turret", 34, 30),
    ("sniper", 30, 44),
    ("boss", 110, 110),
]
FLIP = {"boss"}  # source art faces left; contract is face-right


def chroma_key(img: Image.Image) -> Image.Image:
    """Remove #00FF00 with a greenness ramp + despill (no green edge halos)."""
    rgb = np.asarray(img.convert("RGB")).astype(np.int32)  # int32: (90-g)*255 overflows int16
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    greenness = g - np.maximum(r, b)  # pure green bg -> ~235; sprite pixels -> low/negative
    alpha = np.clip((90 - greenness) * 255 // 82, 0, 255).astype(np.uint8)
    alpha = np.where(greenness <= 8, 255, alpha)
    # Despill: surviving pixels lose their green excess; dark outlines survive.
    mx = np.maximum(r, b)
    g_clean = np.minimum(g, mx + 6)
    out = np.dstack([r, g_clean, b, alpha]).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def components(mask: np.ndarray, min_area: int = 200) -> list[np.ndarray]:
    """Connected components of a boolean mask, as full-size boolean masks."""
    h, w = mask.shape
    visited = np.zeros_like(mask)
    comps: list[np.ndarray] = []
    ys, xs = np.nonzero(mask)
    for sy, sx in zip(ys.tolist(), xs.tolist()):
        if visited[sy, sx]:
            continue
        stack = [(sy, sx)]
        visited[sy, sx] = True
        pts: list[tuple[int, int]] = []
        while stack:
            y, x = stack.pop()
            pts.append((y, x))
            for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
                if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not visited[ny, nx]:
                    visited[ny, nx] = True
                    stack.append((ny, nx))
        if len(pts) >= min_area:  # drop keying noise
            m = np.zeros_like(mask)
            idx = np.array(pts)
            m[idx[:, 0], idx[:, 1]] = True
            comps.append(m)
    return comps


def bbox_of(m: np.ndarray) -> tuple[int, int, int, int]:
    rows = np.where(m.any(axis=1))[0]
    cols = np.where(m.any(axis=0))[0]
    return int(cols[0]), int(rows[0]), int(cols[-1]) + 1, int(rows[-1]) + 1


def detect_sprites(rgba: Image.Image, expected: int) -> list[np.ndarray]:
    """One mask per sprite, sorted left-to-right."""
    mask = np.asarray(rgba)[..., 3] > 40
    comps = components(mask)
    comps.sort(key=lambda m: -int(m.sum()))
    # Merge small fragments into the nearest big component.
    merged: list[np.ndarray] = []
    for c in comps:
        placed = False
        cb = bbox_of(c)
        for i, m in enumerate(merged):
            mb = bbox_of(m)
            near = not (cb[0] > mb[2] + 6 or cb[2] < mb[0] - 6 or cb[1] > mb[3] + 6 or cb[3] < mb[1] - 6)
            if near and int(c.sum()) < 0.25 * int(m.sum()):
                merged[i] = m | c
                placed = True
                break
        if not placed:
            merged.append(c)
    # Split touching sprites (sniper rifle tip touches the boss) at the
    # weakest interior column, erasing a 3px gutter to sever the bridge.
    # The severed rifle segment left in the boss crop is removed later by
    # remove_floaters() in extract().
    guard = 0
    while len(merged) < expected and guard < 4:
        guard += 1
        merged.sort(key=lambda m: -int(m.sum()))
        big = merged[0]
        colcount = big.sum(axis=0)
        nz = np.where(colcount > 0)[0]
        lo = int(nz[0] + len(nz) * 0.25)
        hi = int(nz[0] + len(nz) * 0.75)
        cut = lo + int(np.argmin(colcount[lo:hi]))
        xs_grid = np.arange(big.shape[1])[None, :]
        left = big & (xs_grid < cut - 1)
        right = big & (xs_grid > cut + 1)
        if int(left.sum()) < 400 or int(right.sum()) < 400:
            break
        merged = merged[1:] + [left, right]
    if len(merged) != expected:
        raise SystemExit(f"expected {expected} sprites, detected {len(merged)}")
    merged.sort(key=lambda m: bbox_of(m)[0])
    return merged


def clean_crop(sprite: Image.Image) -> Image.Image:
    """Drop detached fragments inside a crop (split leftovers). Keeps the
    largest component plus tiny near-touching fragments (antenna stems)."""
    arr = np.asarray(sprite).copy()
    comps = components(arr[..., 3] > 40)
    if len(comps) <= 1:
        return sprite
    comps.sort(key=lambda m: -int(m.sum()))
    keep = comps[0]  # largest only — every Gate 2 sprite is one contiguous figure
    arr[..., 3] = np.where(keep, arr[..., 3], 0)
    return Image.fromarray(arr, "RGBA")


def remove_floaters(sprite: Image.Image) -> Image.Image:
    """Erase a thin sliver floating across a wide same-row gap from the
    main mass — the severed sniper-rifle segment inside the boss crop.
    Candidates: pixels right of a >=8px empty gap in their row whose
    vertical run (within the candidate set) is <=5px. Grouped into
    components, a component is erased only if its bbox is short (<=8px)
    and wide (>=12px): the boss's diagonal claw arm forms a tall
    component and is never touched."""
    arr = np.asarray(sprite).copy()
    mask = arr[..., 3] > 40
    cand = np.zeros_like(mask)
    for y in range(mask.shape[0]):
        xs = np.where(mask[y])[0]
        if len(xs) < 2:
            continue
        # Runs of filled pixels in this row; the longest run is the body,
        # every other run separated by a >=8px gap is a candidate. (In
        # source orientation the rifle segment floats LEFT of the boss.)
        breaks = np.where(np.diff(xs) >= 8)[0]
        runs = np.split(xs, breaks + 1)
        main = max(runs, key=len)
        for run in runs:
            if run is not main:
                cand[y, run] = True
    if not cand.any():
        return sprite
    thin = np.zeros_like(mask)
    for x in range(cand.shape[1]):
        ys = np.where(cand[:, x])[0]
        if len(ys) == 0:
            continue
        for run in np.split(ys, np.where(np.diff(ys) > 1)[0] + 1):
            if len(run) <= 12:
                thin[run, x] = True
    changed = False
    for comp in components(thin, min_area=20):
        x0, y0, x1, y1 = bbox_of(comp)
        if (y1 - y0) <= 14 and (x1 - x0) >= 12:
            arr[..., 3] = np.where(comp, 0, arr[..., 3])
            changed = True
    return Image.fromarray(arr, "RGBA") if changed else sprite


def fit_bottom_center(sprite: Image.Image, tw: int, th: int) -> Image.Image:
    w, h = sprite.size
    scale = min(tw / w, th / h)
    nw = max(1, round(w * scale))
    nh = max(1, round(h * scale))
    resized = sprite.resize((nw, nh), Image.NEAREST)
    canvas = Image.new("RGBA", (tw, th), (0, 0, 0, 0))
    canvas.paste(resized, ((tw - nw) // 2, th - nh), resized)
    return canvas


def tint(img: Image.Image, r_mul: float, g_mul: float, b_mul: float) -> Image.Image:
    arr = np.asarray(img).astype(np.float32)
    arr[..., 0] *= r_mul
    arr[..., 1] *= g_mul
    arr[..., 2] *= b_mul
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGBA")


def extract(rgba: Image.Image, m: np.ndarray, floaters: bool = False) -> Image.Image:
    """RGBA image containing only the masked sprite, cropped tight.
    floaters=True only for the boss: it is the one sprite with a foreign
    object (the severed sniper rifle) inside its crop; the same heuristic
    would eat held gun barrels on the other sprites."""
    arr = np.asarray(rgba).copy()
    arr[..., 3] = np.where(m, arr[..., 3], 0)
    out = clean_crop(Image.fromarray(arr, "RGBA").crop(bbox_of(m)))
    return remove_floaters(out) if floaters else out


def process(sheet: str, targets: list[tuple[str, int, int]]) -> dict[str, Image.Image]:
    rgba = chroma_key(Image.open(RAW / sheet))
    masks = detect_sprites(rgba, len(targets))
    results: dict[str, Image.Image] = {}
    for (name, tw, th), m in zip(targets, masks):
        sprite = extract(rgba, m, floaters=(name == "boss"))
        if name in FLIP:
            sprite = sprite.transpose(Image.FLIP_LEFT_RIGHT)
        results[name] = fit_bottom_center(sprite, tw, th)
        print(f"{sheet} -> {name}.png  box={bbox_of(m)}  out={tw}x{th}")
    return results


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    heroes = process("heroes.png", HERO_TARGETS)
    enemies = process("enemies.png", ENEMY_TARGETS)
    # Miniboss: the boss mech scaled down + warm steel tint (distinct read).
    boss_rgba = chroma_key(Image.open(RAW / "enemies.png"))
    boss_mask = detect_sprites(boss_rgba, len(ENEMY_TARGETS))[-1]
    boss_sprite = extract(boss_rgba, boss_mask, floaters=True).transpose(Image.FLIP_LEFT_RIGHT)
    enemies["miniboss"] = fit_bottom_center(tint(boss_sprite, 1.06, 0.84, 0.72), 76, 84)
    print("enemies.png -> miniboss.png  (boss-derived, tinted)  out=76x84")
    for name, img in {**heroes, **enemies}.items():
        img.save(OUT / f"{name}.png")
    print(f"wrote {len(heroes) + len(enemies)} sprites to {OUT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
