#!/usr/bin/env python3
"""
Package the itch.io HTML5 demo (WP3).

Runs the demo build (VITE_DEMO_MODE=1, VITE_BASE=./) and zips dist/
into dist-itch/contralike-demo-itch.zip with index.html at the archive
root — itch.io requires the entry point at the top level of the zip.
All asset URLs in the demo build are relative (./assets/...), so the
game resolves its sprites/biomes/audio inside itch.io's iframe CDN.
"""
from __future__ import annotations

import os
import subprocess
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, "dist")
OUT_DIR = os.path.join(ROOT, "dist-itch")
OUT_ZIP = os.path.join(OUT_DIR, "contralike-demo-itch.zip")


def main() -> int:
    env = dict(os.environ, VITE_DEMO_MODE="1", VITE_BASE="./")
    print("building demo (VITE_DEMO_MODE=1, VITE_BASE=./)…")
    subprocess.run(["npm", "run", "build"], cwd=ROOT, env=env, check=True)

    index_html = os.path.join(DIST, "index.html")
    if not os.path.isfile(index_html):
        print("ERROR: dist/index.html missing after build", file=sys.stderr)
        return 1
    with open(index_html, encoding="utf8") as fh:
        html = fh.read()
    if 'src="./assets/' not in html and 'href="./assets/' not in html:
        print("ERROR: built index.html does not use relative ./assets/ paths", file=sys.stderr)
        return 1

    os.makedirs(OUT_DIR, exist_ok=True)
    count = 0
    with zipfile.ZipFile(OUT_ZIP, "w", zipfile.ZIP_DEFLATED) as zf:
        for dirpath, _dirs, files in os.walk(DIST):
            for name in files:
                full = os.path.join(dirpath, name)
                arc = os.path.relpath(full, DIST)
                zf.write(full, arc)
                count += 1
    with zipfile.ZipFile(OUT_ZIP) as zf:
        names = zf.namelist()
    assert "index.html" in names, "index.html must sit at the zip root"
    print(f"wrote {OUT_ZIP} ({count} files, index.html at root)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
