#!/usr/bin/env python3
"""Convert the archived AWStroy OPBH group photo and original drawings to WebP."""
import csv
import hashlib
from pathlib import Path
from PIL import Image

ASSETS = Path("awstroy-platform-railings/assets")
OUTPUT_DIR = Path("images/ograzhdenie-opbh")
PHOTO = ASSETS / "OPTH-ograzhdenie-ploshchadki-opth-10-7-seriya-1-450-3-7-94-01-c9fd1f92bb52.jpg"
DRAWING_10 = ASSETS / "OPBH-ograzhdenie-ploshchadki-opbh-10-9-seriya-1-450-3-7-94-03-a7735243e20e.jpg"
DRAWING_12 = ASSETS / "OPBH-ograzhdenie-ploshchadki-opbh-12-9-seriya-1-450-3-7-94-03-b6311cb13700.jpg"
PHOTO_URL = "https://awstroy.ru/wa-data/public/shop/products/74/60/216074/images/188872/188872.970.jpg"
DRAWING_10_URL = "https://awstroy.ru/wa-data/public/shop/products/26/60/216026/images/512941/512941.970.jpg"
DRAWING_12_URL = "https://awstroy.ru/wa-data/public/shop/products/50/60/216050/images/512974/512974.970.jpg"
PRODUCT_10_URL = "https://awstroy.ru/product/ograzhdenie-ploshchadki-opbh-10-9-seriya-1-450-3-7-94/"
PRODUCT_12_URL = "https://awstroy.ru/product/ograzhdenie-ploshchadki-opbh-12-9-seriya-1-450-3-7-94/"

def convert(source: Path, target: Path):
    if not source.is_file():
        raise SystemExit(f"Missing archived AWStroy source: {source}")
    raw = source.read_bytes()
    with Image.open(source) as image:
        width, height = image.size
        image.convert("RGB").save(target, "WEBP", quality=94, method=6)
    return {
        "source_file": str(source),
        "output_file": str(target),
        "sha256_source": hashlib.sha256(raw).hexdigest(),
        "width": width,
        "height": height,
    }

def main():
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    records = []
    for role, source, filename, product_url, image_url in [
        ("shared-product-photo", PHOTO, "vid-1.webp", PRODUCT_10_URL, PHOTO_URL),
        ("original-drawing-height-1000", DRAWING_10, "chertezh-10.webp", PRODUCT_10_URL, DRAWING_10_URL),
        ("original-drawing-height-1200", DRAWING_12, "chertezh-12.webp", PRODUCT_12_URL, DRAWING_12_URL),
    ]:
        target = OUTPUT_DIR / filename
        record = convert(source, target)
        record.update({"role": role, "product_url": product_url, "image_url": image_url})
        records.append(record)
    with (OUTPUT_DIR / "manifest.csv").open("w", newline="", encoding="utf-8-sig") as handle:
        fields = ["role", "source_file", "output_file", "product_url", "image_url", "sha256_source", "width", "height"]
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        writer.writerows(records)
    (OUTPUT_DIR / "SOURCE.txt").write_text(
        "Фотография и оригинальные чертежи ОПБХ взяты из ранее сохранённой выгрузки AWСтрой; повторного скачивания не было.\n"
        "Фото — общий вид бокового ограждения; чертёж 10 — высота 1000 мм; чертёж 12 — высота 1200 мм.\n"
        "Для всех 12-метровых исполнений используется чертёж 12-9: его таблица подтверждает размеры и массы, включая ОПБХ-12,48.\n"
        "Отдельный архивный файл из карточки ОПБХ-12,48 не подключён: в его таблице указана высота 1000 мм, хотя карточка AWСтрой для ОПБХ-12,48 указывает 1200 мм и массу 38,7 кг.\n"
        "Исходные карточки и URL файлов приведены в manifest.csv.\n",
        encoding="utf-8",
    )
    print("Converted one shared photo and two original OPBH drawings from archived files; no network access used.")

if __name__ == "__main__":
    main()
