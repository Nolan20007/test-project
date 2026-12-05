#!/usr/bin/env python3
"""Convert the already archived original OPTG drawing to the catalog WebP asset."""
import csv
import hashlib
from pathlib import Path
from PIL import Image

SOURCE = Path("awstroy-platform-railings/assets/OPTG-ograzhdenie-ploshchadki-optg-10-7-seriya-1-450-3-7-94-03-89501dc73150.jpg")
OUTPUT_DIR = Path("images/ograzhdenie-optg")
OUTPUT = OUTPUT_DIR / "chertezh.webp"
SOURCE_URL = "https://awstroy.ru/wa-data/public/shop/products/75/60/216075/images/512937/512937.970.jpg"
PRODUCT_URL = "https://awstroy.ru/product/ograzhdenie-ploshchadki-optg-10-7-seriya-1-450-3-7-94/"

def main():
    if not SOURCE.is_file():
        raise SystemExit(f"Missing archived AWStroy drawing: {SOURCE}")
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    raw = SOURCE.read_bytes()
    with Image.open(SOURCE) as image:
        width, height = image.size
        image.convert("RGB").save(OUTPUT, "WEBP", quality=94, method=6)
    with (OUTPUT_DIR / "manifest.csv").open("w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.DictWriter(handle, fieldnames=["role", "source_file", "output_file", "product_url", "image_url", "sha256_source", "width", "height"])
        writer.writeheader()
        writer.writerow({
            "role": "original-optg-drawing",
            "source_file": str(SOURCE),
            "output_file": str(OUTPUT),
            "product_url": PRODUCT_URL,
            "image_url": SOURCE_URL,
            "sha256_source": hashlib.sha256(raw).hexdigest(),
            "width": width,
            "height": height,
        })
    (OUTPUT_DIR / "SOURCE.txt").write_text(
        "Оригинальный чертёж ОПТГ из сохранённой выгрузки AWСтрой.\n"
        "Чертёж содержит схему торцевого ограждения и таблицу четырёх исполнений ОПТГ 10.7, 10.9, 12.7 и 12.9.\n"
        "Исходная карточка и URL файла указаны в manifest.csv. Повторного скачивания не было.\n",
        encoding="utf-8",
    )
    print(f"Converted archived OPTG drawing to {OUTPUT} ({width}x{height}); no network access used.")

if __name__ == "__main__":
    main()
