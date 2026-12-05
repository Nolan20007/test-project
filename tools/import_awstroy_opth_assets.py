#!/usr/bin/env python3
"""Convert the already archived original OPTH photo and drawing to WebP."""
import csv
import hashlib
from pathlib import Path
from PIL import Image

SOURCE_DIR = Path("awstroy-platform-railings/assets")
OUTPUT_DIR = Path("images/ograzhdenie-opth")
FILES = [
    {
        "role": "shared-cold-formed-end-photo",
        "source": "OPTH-ograzhdenie-ploshchadki-opth-10-7-seriya-1-450-3-7-94-02-951138c74207.jpg",
        "output": "vid-1.webp",
        "product_url": "https://awstroy.ru/product/ograzhdenie-ploshchadki-opth-10-7-seriya-1-450-3-7-94/",
        "image_url": "https://awstroy.ru/wa-data/public/shop/products/74/60/216074/images/188873/188873.970.jpg",
        "quality": 92,
    },
    {
        "role": "original-opth-drawing",
        "source": "OPTH-ograzhdenie-ploshchadki-opth-10-7-seriya-1-450-3-7-94-03-f245cf7f1046.jpg",
        "output": "chertezh.webp",
        "product_url": "https://awstroy.ru/product/ograzhdenie-ploshchadki-opth-10-7-seriya-1-450-3-7-94/",
        "image_url": "https://awstroy.ru/wa-data/public/shop/products/74/60/216074/images/512975/512975.970.jpg",
        "quality": 94,
    },
]

def main():
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    rows = []
    for item in FILES:
        source = SOURCE_DIR / item["source"]
        if not source.is_file():
            raise SystemExit(f"Missing archived AWStroy source image: {source}")
        raw = source.read_bytes()
        with Image.open(source) as image:
            width, height = image.size
            image.convert("RGB").save(OUTPUT_DIR / item["output"], "WEBP", quality=item["quality"], method=6)
        rows.append({
            "role": item["role"],
            "source_file": str(source),
            "output_file": str(OUTPUT_DIR / item["output"]),
            "product_url": item["product_url"],
            "image_url": item["image_url"],
            "sha256_source": hashlib.sha256(raw).hexdigest(),
            "width": width,
            "height": height,
        })
    with (OUTPUT_DIR / "manifest.csv").open("w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    (OUTPUT_DIR / "SOURCE.txt").write_text(
        "Оригинальные материалы AWСтрой для каталога ОПТХ серии 1.450.3-7.94.\n"
        "Фотография изделия и оригинальный чертёж взяты из галереи карточки ОПТХ 10.7.\n"
        "Чертёж содержит схему торцевого ограждения и таблицу четырёх исполнений: "
        "ОПТХ 10.7, 10.9, 12.7 и 12.9.\n"
        "Исходные URL карточки и изображений сохранены в manifest.csv.\n"
        "Файлы преобразованы из уже сохранённой выгрузки; повторного скачивания не было.\n",
        encoding="utf-8",
    )
    print("Imported one shared OPTH photo and the original four-model drawing; no network access used.")

if __name__ == "__main__":
    main()
