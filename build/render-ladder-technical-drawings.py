#!/usr/bin/env python3
"""Render the original 1.450.3-7.94 issue 2 ladder drawings for LGF/LGR product pages."""
from pathlib import Path
import fitz
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
PDF = ROOT / "files" / "Tipovye-konstrukcii-izdeliya-i-uzly-zdanij-i-sooruzhenij-Seriya-1.450.3-7.94-Vypusk-2.pdf"
OUT = ROOT / "images" / "series-1-450-3-7-94"
OUT.mkdir(parents=True, exist_ok=True)

if not PDF.exists():
    raise SystemExit(f"Source PDF not found: {PDF}")

doc = fitz.open(PDF)

def render(page_index: int, filename: str, clip=None, scale: float = 1.65):
    page = doc[page_index]
    pix = page.get_pixmap(
        matrix=fitz.Matrix(scale, scale),
        clip=fitz.Rect(*clip) if clip else None,
        colorspace=fitz.csRGB,
        alpha=False,
        annots=True,
    )
    image = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    image.save(OUT / filename, "WEBP", quality=88, method=6)
    print(f"Rendered {filename}: {image.width}x{image.height}")

# Issue 2, PDF page 5 / sheet 4: general arrangement and sections for 45-degree ladders.
render(4, "chertezh-lg-45-1.webp")
# Issue 2, PDF page 6 / sheet 5: general arrangement and sections for 60-degree ladders.
render(5, "chertezh-lg-60-1.webp")
# Compact crops for catalogue thumbnails (main side elevation and front view).
render(4, "chertezh-lg-45-mini.webp", clip=(35, 40, 520, 780), scale=1.9)
render(5, "chertezh-lg-60-mini.webp", clip=(35, 40, 520, 780), scale=1.9)
# Issue 2, sheet 6: exact step details. Keep only the relevant type for each family.
render(5, "chertezh-stupen-f.webp", clip=(115, 75, 510, 355), scale=2.0)
render(5, "chertezh-stupen-r.webp", clip=(115, 370, 510, 570), scale=2.0)

doc.close()
