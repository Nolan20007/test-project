#!/usr/bin/env python3
"""Import only the verified OPBG AWStroy images already present in this branch."""
import csv
import hashlib
from pathlib import Path
from PIL import Image

SOURCE_DIR = Path("awstroy-platform-railings/assets")
OUTPUT_DIR = Path("images/ograzhdenie-opbg")

FILES = [
    {
        "role": "shared-hot-bent-photo",
        "source": "OPTG-ograzhdenie-ploshchadki-optg-12-7-seriya-1-450-3-7-94-01-9cb12c054ac9.jpg",
        "output": "vid-1.webp",
        "product_url": "https://awstroy.ru/product/ograzhdenie-ploshchadki-optg-12-7-seriya-1-450-3-7-94",
        "image_url": "https://awstroy.ru/wa-data/public/shop/products/79/60/216079/images/188768/188768.970.jpg",
    },
    {
        "role": "original-drawing-10",
        "source": "OPBG-ograzhdenie-ploshchadki-opbg-10-9-seriya-1-450-3-7-94-03-b91a6cb5cbff.jpg",
        "output": "chertezh-10.webp",
        "product_url": "https://awstroy.ru/product/ograzhdenie-ploshchadki-opbg-10-9-seriya-1-450-3-7-94",
        "image_url": "https://awstroy.ru/wa-data/public/shop/products/27/60/216027/images/512913/512913.970.jpg",
    },
    {
        "role": "original-drawing-12",
        "source": "OPBG-ograzhdenie-ploshchadki-opbg-12-9-seriya-1-450-3-7-94-03-7ca7cac4e52d.jpg",
        "output": "chertezh-12.webp",
        "product_url": "https://awstroy.ru/product/ograzhdenie-ploshchadki-opbg-12-9-seriya-1-450-3-7-94",
        "image_url": "https://awstroy.ru/wa-data/public/shop/products/51/60/216051/images/512925/512925.970.jpg",
    },
]

def main():
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    manifest = []
    for item in FILES:
        source = SOURCE_DIR / item["source"]
        if not source.is_file():
            raise SystemExit(f"Missing verified AWStroy source image: {source}")
        raw = source.read_bytes()
        with Image.open(source) as image:
            width, height = image.size
            image.convert("RGB").save(OUTPUT_DIR / item["output"], "WEBP", quality=92, method=6)
        manifest.append({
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
        writer = csv.DictWriter(handle, fieldnames=list(manifest[0]))
        writer.writeheader()
        writer.writerows(manifest)
    (OUTPUT_DIR / "SOURCE.txt").write_text(
        "Оригинальные материалы AWСтрой для каталога ОПБГ, серия 1.450.3-7.94.\n"
        "Фото: общий вид горячегнутой группы ОПБГ/ОПТГ.\n"
        "Чертежи: два оригинальных листа AWСтрой — исполнения с высотой H=1000 и H=1200 мм; "
        "каждый лист содержит номенклатурную таблицу для 12 длин.\n"
        "Исходные карточки и URL файлов сохранены в manifest.csv.\n"
        "Файлы преобразованы из уже сохранённой выгрузки; повторных запросов к AWСтрой не было.\n",
        encoding="utf-8",
    )
    print("Imported 1 shared photo and 2 original OPBG drawings from the existing source archive.")

if __name__ == "__main__":
    main()
