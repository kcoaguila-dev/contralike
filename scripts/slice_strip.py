#!/usr/bin/env python3
"""
Extract a horizontal nearest-neighbor sprite strip from a video (via ffmpeg)
or a folder of PNG/JPG frames on a #00FF00 chroma-key green background.

Usage:
  python3 scripts/slice_strip.py input_clip.mp4 --out public/assets/sprites/p1_run.png --w 32 --h 48 --frames 6
  python3 scripts/slice_strip.py frames_dir/ --out public/assets/sprites/p1_run.png --w 32 --h 48
"""
import argparse
import glob
import os
import subprocess
import tempfile
from PIL import Image
import numpy as np


def chroma_key_frame(im: Image.Image) -> Image.Image:
    rgba = np.array(im.convert("RGBA"), dtype=np.int16)
    r, g, b, a = rgba[:, :, 0], rgba[:, :, 1], rgba[:, :, 2], rgba[:, :, 3]
    excess = g - np.maximum(r, b)
    mask_bg = (g > 110) & (excess > 35)
    a = np.where(mask_bg, 0, 255)
    # Suppress green spill on remaining edge pixels.
    spill = (excess > 12) & (~mask_bg)
    g = np.where(spill, np.maximum(r, b), g)
    out = np.stack([r, g, b, a], axis=-1).clip(0, 255).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def fit_bottom_center(im: Image.Image, target_w: int, target_h: int) -> Image.Image:
    bbox = im.getbbox()
    if not bbox:
        return Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
    crop = im.crop(bbox)
    cw, ch = crop.size
    scale = min(target_w / cw, target_h / ch)
    nw, nh = max(1, int(round(cw * scale))), max(1, int(round(ch * scale)))
    resized = crop.resize((nw, nh), Image.Resampling.NEAREST)
    canvas = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
    canvas.paste(resized, ((target_w - nw) // 2, target_h - nh), resized)
    return canvas


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("source", help="Video file or directory of frame images")
    ap.add_argument("--out", required=True, help="Output horizontal strip PNG path")
    ap.add_argument("--w", type=int, default=32, help="Frame width in pixels")
    ap.add_argument("--h", type=int, default=48, help="Frame height in pixels")
    ap.add_argument("--frames", type=int, default=6, help="Number of evenly sampled frames")
    args = ap.parse_args()

    tmp_dir = None
    if os.path.isdir(args.source):
        paths = sorted(glob.glob(os.path.join(args.source, "*.png")) + glob.glob(os.path.join(args.source, "*.jpg")))
    else:
        tmp_dir = tempfile.TemporaryDirectory()
        subprocess.run(
            ["ffmpeg", "-y", "-i", args.source, "-vf", "fps=12", os.path.join(tmp_dir.name, "f_%04d.png")],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        paths = sorted(glob.glob(os.path.join(tmp_dir.name, "*.png")))

    if not paths:
        raise SystemExit("No frames found.")

    if len(paths) > args.frames:
        idxs = [int(round(i * (len(paths) - 1) / (args.frames - 1))) for i in range(args.frames)]
        paths = [paths[i] for i in idxs]

    strip = Image.new("RGBA", (args.w * len(paths), args.h), (0, 0, 0, 0))
    for i, p in enumerate(paths):
        keyed = chroma_key_frame(Image.open(p))
        framed = fit_bottom_center(keyed, args.w, args.h)
        strip.paste(framed, (i * args.w, 0), framed)

    os.makedirs(os.path.dirname(args.out) or ".", exist_ok=True)
    strip.save(args.out)
    print(f"Wrote {len(paths)}-frame strip ({strip.size[0]}x{strip.size[1]}) -> {args.out}")
    if tmp_dir:
        tmp_dir.cleanup()


if __name__ == "__main__":
    main()
