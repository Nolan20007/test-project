#!/usr/bin/env python3
"""Изолированная выгрузка оригинальных изображений одной карточки ОСХ с AWСтрой.

Скрипт не обходит категории и другие марки. Сохраняет оригиналы галереи
карточки ОСХ-36 в отдельный архив для последующей визуальной проверки:
фотографию не публикуем (на сайте повторно используем фото ОСГ).
"""
from __future__ import annotations
import argparse, csv, re, sys, time
from pathlib import Path
from urllib.parse import urljoin, urlparse, urldefrag
from urllib.robotparser import RobotFileParser
import requests
from bs4 import BeautifulSoup

PRODUCT_URL = "https://awstroy.ru/product/ograzhdenie-stremyanki-oskh-36-seriya-1-450-3-7-94/"
DOMAIN = "awstroy.ru"
HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; SeriesAssetCollector/1.0; +https://stremyanki-dlya-kolodcev.ru/)"}
EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".avif"}

def clean(url: str) -> str:
    return urldefrag(url)[0]

def allowed(session: requests.Session) -> bool:
    parser = RobotFileParser()
    try:
        r = session.get("https://awstroy.ru/robots.txt", timeout=20)
        r.raise_for_status()
        parser.parse(r.text.splitlines())
        return parser.can_fetch(HEADERS["User-Agent"], PRODUCT_URL)
    except requests.RequestException as exc:
        print(f"[STOP] Не удалось проверить robots.txt: {exc}")
        return False

def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--download", action="store_true")
    ap.add_argument("--output", default="awstroy-oskh-source")
    args = ap.parse_args()
    session = requests.Session()
    session.headers.update(HEADERS)
    if not allowed(session):
        print("[STOP] robots.txt не разрешает доступ или проверка недоступна.")
        return 2
    response = session.get(PRODUCT_URL, timeout=30)
    response.raise_for_status()
    soup = BeautifulSoup(response.text, "html.parser")
    title_node = soup.select_one("h1.product_title, h1")
    title = title_node.get_text(" ", strip=True) if title_node else "Ограждение стремянки ОСХ 36"
    gallery = soup.select_one(".woocommerce-product-gallery") or soup
    found = {}
    for img in gallery.select("img[alt]"):
        alt = img.get("alt", "").strip()
        if "ограждение стремянки осх 36" not in alt.casefold():
            continue
        anchor = img.find_parent("a")
        candidates = []
        if anchor and anchor.get("href"):
            candidates.append(anchor["href"])
        candidates.extend([img.get("data-large_image"), img.get("data-src"), img.get("src")])
        for raw in candidates:
            if not raw:
                continue
            url = clean(urljoin(PRODUCT_URL, raw.strip()))
            parsed = urlparse(url)
            if parsed.hostname not in {DOMAIN, "www." + DOMAIN} or Path(parsed.path).suffix.lower() not in EXTENSIONS:
                continue
            # Для галереи сохраняем только полноразмерный оригинал, не миниатюры.
            if ".970." not in parsed.path:
                continue
            found.setdefault(url, {"url": url, "alt": alt})
            break
    if not found:
        print("[STOP] Не найдены оригинальные изображения .970 с подписью ОСХ 36.")
        return 1
    out = Path(args.output) / "OSKH"
    rows = []
    for i, item in enumerate(found.values(), 1):
        ext = Path(urlparse(item["url"]).path).suffix.lower()
        filename = f"oskh-36-gallery-{i:02d}{ext}"
        saved = ""
        status = "найдено; предварительный просмотр"
        if args.download:
            time.sleep(1.0)
            r = session.get(item["url"], timeout=45)
            r.raise_for_status()
            if not r.headers.get("Content-Type", "").lower().startswith("image/"):
                status = "пропуск: ответ не является изображением"
            else:
                out.mkdir(parents=True, exist_ok=True)
                target = out / filename
                target.write_bytes(r.content)
                if target.stat().st_size < 2000:
                    target.unlink(missing_ok=True)
                    status = "ошибка: файл меньше 2 КБ"
                else:
                    saved = str(target)
                    status = f"скачано ({target.stat().st_size} байт)"
        print(f"{i}. {status}: {item['url']}")
        rows.append({"product": title, "product_url": PRODUCT_URL, "image_url": item["url"], "alt": item["alt"], "saved_file": saved, "status": status})
    root = Path(args.output)
    root.mkdir(parents=True, exist_ok=True)
    with (root / "manifest.csv").open("w", newline="", encoding="utf-8-sig") as f:
        writer = csv.DictWriter(f, fieldnames=["product","product_url","image_url","alt","saved_file","status"])
        writer.writeheader(); writer.writerows(rows)
    (root / "SOURCE.txt").write_text("Источник: одна карточка ОСХ-36 на AWСтрой.\n" + PRODUCT_URL + "\nСохранены только полноразмерные оригиналы галереи. Назначение изображений (фото/чертёж) определяется после визуальной проверки; ничего автоматически не публикуется.\n", encoding="utf-8")
    print(f"Найдено оригиналов галереи ОСХ-36: {len(rows)}; фотографии и чертежи пока не разделяются автоматически.")
    return 0

if __name__ == "__main__":
    try: raise SystemExit(main())
    except KeyboardInterrupt: raise SystemExit(130)
