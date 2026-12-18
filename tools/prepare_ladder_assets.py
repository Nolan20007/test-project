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

    # Reuse identical product renders rather than saving a copy for every family.
    for output_name, families in SHARED_PHOTO_GROUPS.items():
        photo_paths = [pick(args.source, family, "45", "01") for family in families]
        if len({digest(path) for path in photo_paths}) != 1:
            raise RuntimeError(f"Expected identical shared photo for {families}")
        open_rgb(photo_paths[0]).save(args.destination / output_name, "WEBP", quality=90, method=6)

    # The source sheets repeat a model table also shown in the catalogue. Keep
    # only the technical views, avoiding a second (sometimes inconsistent) table.
    for family in FAMILIES:
        sheet_45 = open_rgb(pick(args.source, family, "45", "06"))
        sheet_60 = open_rgb(pick(args.source, family, "60", "06"))
        view_45 = sheet_45.crop((0, 0, round(sheet_45.width * 0.47), sheet_45.height))
        view_60 = sheet_60.crop((0, 0, sheet_60.width, round(sheet_60.height * 0.38)))
        height = max(view_45.height, view_60.height)
        canvas = Image.new("RGB", (view_45.width + view_60.width, height), "white")
        canvas.paste(view_45, (0, (height - view_45.height) // 2))
        canvas.paste(view_60, (view_45.width, (height - view_60.height) // 2))
        canvas.save(args.destination / f"ladder-drawing-{family.lower()}.webp", "WEBP", quality=94, method=6)

    generated = sorted(path.name for path in args.destination.glob("ladder-*.webp"))
    if len(generated) != 7:
        raise RuntimeError(f"Expected 7 shared assets, got {len(generated)}: {generated}")
    print("Prepared shared assets:")
    for name in generated:
        path = args.destination / name
        print(f"  {name}: {path.stat().st_size} bytes")


if __name__ == "__main__":
    main()
