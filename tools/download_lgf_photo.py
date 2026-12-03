#!/usr/bin/env python3
"""Download the single shared LGF product photo from the cited awstroy.ru product page."""
from io import BytesIO
from pathlib import Path
from urllib.request import Request, urlopen
from PIL import Image

PHOTO_URL = "https://awstroy.ru/wa-data/public/shop/products/37/59/215937/images/216768/216768.667.jpg"
PRODUCT_URL = "https://awstroy.ru/product/lestnica-lgf-45-6-7-seriya-1-450-3-7-94/"
OUTPUT = Path(__file__).resolve().parents[1] / "images" / "lgf" / "lgf-foto.webp"

request = Request(
    PHOTO_URL,
    headers={
        "User-Agent": "Mozilla/5.0 (compatible; SeriesPhotoCollector/1.0; +https://stremyanki-dlya-kolodcev.ru/)",
        "Referer": PRODUCT_URL,
    },
)
with urlopen(request, timeout=45) as response:
    content_type = response.headers.get("Content-Type", "").lower()
    if not content_type.startswith("image/"):
        raise SystemExit(f"Source did not return an image: {content_type}")
    data = response.read()

image = Image.open(BytesIO(data)).convert("RGB")
if image.width < 200 or image.height < 200:
    raise SystemExit(f"Unexpected image dimensions: {image.size}")
OUTPUT.parent.mkdir(parents=True, exist_ok=True)
image.save(OUTPUT, "WEBP", quality=88, method=6)
print(f"Saved one shared LGF photo: {OUTPUT} ({image.width}x{image.height}, source {len(data)} bytes)")
