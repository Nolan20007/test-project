#!/usr/bin/env python3
"""Prepare one shared photo and one combined 45°/60° drawing per ladder family."""
from __future__ import annotations

import argparse
import hashlib
from pathlib import Path

from PIL import Image, ImageOps

FAMILIES = ("LGF", "LGR", "LHF", "LHR", "LHV")
SHARED_PHOTO_GROUPS = {
    "ladder-photo-lgf-lhf-lhv.webp": ("LGF", "LHF", "LHV"),
    "ladder-photo-lgr-lhr.webp": ("LGR", "LHR"),
}


def pick(source: Path, family: str, angle: str, suffix: str) -> Path:
    matches = sorted((source / family).glob(f"*{angle}-6-7*{suffix}*.jpg"))
    if not matches:
        raise FileNotFoundError(f"No {angle}° {suffix} source for {family}")
    return matches[-1]


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def open_rgb(path: Path) -> Image.Image:
    with Image.open(path) as image:
        return ImageOps.exif_transpose(image).convert("RGB")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--destination", type=Path, required=True)
    args = parser.parse_args()
    args.destination.mkdir(parents=True, exist_ok=True)

    # The source catalogue reuses exactly the same main render across these families.
    for output_name, families in SHARED_PHOTO_GROUPS.items():
        photo_paths = [pick(args.source, family, "45", "01") for family in families]
        hashes = {digest(path) for path in photo_paths}
        if len(hashes) != 1:
            raise RuntimeError(f"Expected identical shared photo for {families}; got {len(hashes)} different files")
        open_rgb(photo_paths[0]).save(args.destination / output_name, "WEBP", quality=90, method=6)

    # Keep both angle drawings in one composite asset per family, not duplicated per model.
    for family in FAMILIES:
        drawing_45 = open_rgb(pick(args.source, family, "45", "06"))
        drawing_60 = open_rgb(pick(args.source, family, "60", "06"))
        height = max(drawing_45.height, drawing_60.height)
        canvas = Image.new("RGB", (drawing_45.width + drawing_60.width, height), "white")
        canvas.paste(drawing_45, (0, (height - drawing_45.height) // 2))
        canvas.paste(drawing_60, (drawing_45.width, (height - drawing_60.height) // 2))
        canvas.save(args.destination / f"ladder-drawing-{family.lower()}.webp", "WEBP", quality=94, method=6)

    generated = sorted(path.name for path in args.destination.glob("ladder-*.webp"))
    expected = 7
    if len(generated) != expected:
        raise RuntimeError(f"Expected {expected} shared assets, got {len(generated)}: {generated}")
    print("Prepared shared assets:")
    for name in generated:
        path = args.destination / name
        print(f"  {name}: {path.stat().st_size} bytes")


if __name__ == "__main__":
    main()
