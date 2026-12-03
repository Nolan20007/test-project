#!/usr/bin/env python3
"""Сбор фотографий лестниц серии 1.450.3-7.94 с awstroy.ru.
По умолчанию только поиск; для загрузки требуется --download.
Зависимости: python -m pip install requests beautifulsoup4
"""
from __future__ import annotations

import argparse
import csv
import re
import sys
import time
from pathlib import Path
from urllib.parse import urljoin, urlparse, urldefrag
from urllib.robotparser import RobotFileParser

import requests
from bs4 import BeautifulSoup

CATEGORY_URL = "https://awstroy.ru/category/lestnitsy-i-ograzhdeniya/"
DOMAIN = "awstroy.ru"
SERIES_TEXT = "1.450.3-7.94"
SERIES_SLUG = "1-450-3-7-94"
FAMILIES = ("LGF", "LGR", "LGV", "LHF", "LHR", "LHV")
FAMILY_RE = re.compile(r"\b(" + "|".join(FAMILIES) + r")\b", re.I)
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".avif"}
HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; SeriesPhotoCollector/1.0; +https://stremyanki-dlya-kolodcev.ru/)"}


def clean_url(url: str) -> str:
    url, _ = urldefrag(url)
    return url.rstrip("/")


def same_site(url: str) -> bool:
    host = (urlparse(url).hostname or "").lower()
    return host == DOMAIN or host.endswith("." + DOMAIN)


def family_from_text(text: str) -> str | None:
    match = FAMILY_RE.search(text.upper())
    return match.group(1).upper() if match else None


def make_session() -> requests.Session:
    session = requests.Session()
    session.headers.update(HEADERS)
    return session


def check_robots(session: requests.Session) -> bool:
    parser = RobotFileParser()
    try:
        response = session.get("https://awstroy.ru/robots.txt", timeout=20)
        response.raise_for_status()
        parser.parse(response.text.splitlines())
        return parser.can_fetch(HEADERS["User-Agent"], CATEGORY_URL)
    except requests.RequestException as exc:
        print(f"[СТОП] Не удалось проверить robots.txt: {exc}")
        return False


def get_soup(session: requests.Session, url: str) -> BeautifulSoup:
    response = session.get(url, timeout=30)
    response.raise_for_status()
    response.encoding = response.apparent_encoding or response.encoding
    return BeautifulSoup(response.text, "html.parser")


def discover_products(session: requests.Session, delay: float, limit: int | None):
    queue = [CATEGORY_URL]
    visited: set[str] = set()
    products: dict[str, dict[str, str]] = {}

    while queue:
        page_url = clean_url(queue.pop(0))
        if page_url in visited:
            continue
        visited.add(page_url)
        print(f"[КАТЕГОРИЯ] {page_url}")
        soup = get_soup(session, page_url)

        for anchor in soup.select('a[href*="/product/"]'):
            href = clean_url(urljoin(page_url, anchor.get("href", "")))
            if not same_site(href):
                continue
            image = anchor.find("img")
            label = " ".join(filter(None, [
                anchor.get_text(" ", strip=True),
                anchor.get("title", ""),
                image.get("alt", "") if image else "",
            ]))
            series_match = SERIES_TEXT in label or SERIES_SLUG in href.lower()
            family = family_from_text(label + " " + href)
            if series_match and family:
                products.setdefault(href, {
                    "url": href,
                    "label": label.strip() or href.rsplit("/", 1)[-1],
                    "family": family,
                })

        next_links = soup.select(
            'a.next.page-numbers[href], a[rel~="next"][href], .woocommerce-pagination a[href]'
        )
        for link in next_links:
            href = clean_url(urljoin(page_url, link.get("href", "")))
            if same_site(href) and "/category/" in href and href not in visited and href not in queue:
                queue.append(href)

        if limit and len(products) >= limit:
            break
        time.sleep(delay)

    return list(products.values())[:limit]


def largest_srcset(srcset: str) -> str | None:
    choices = []
    for item in srcset.split(","):
        parts = item.strip().split()
        if not parts:
            continue
        match = re.search(r"(\d+)(?:w|x)", parts[1]) if len(parts) > 1 else None
        choices.append((int(match.group(1)) if match else 0, parts[0]))
    return max(choices, default=(0, None))[1]


def extract_product_images(soup: BeautifulSoup, page_url: str):
    gallery = soup.select_one(
        ".woocommerce-product-gallery, .product-gallery, .woocommerce-product-gallery__wrapper"
    ) or soup
    elements = []
    for selector in (
        ".woocommerce-product-gallery__image a",
        ".woocommerce-product-gallery__image img",
        "a[data-large_image]",
        "img[data-large_image]",
    ):
        elements.extend(gallery.select(selector))

    found = {}
    for element in elements:
        image = element if element.name == "img" else element.find("img")
        candidates = [
            element.get("data-large_image"), element.get("href"), element.get("data-src"),
            image.get("data-large_image") if image else None,
            image.get("data-src") if image else None,
            largest_srcset(image.get("srcset", "")) if image else None,
            image.get("src") if image else None,
        ]
        for raw in candidates:
            if not raw:
                continue
            image_url = urljoin(page_url, raw.strip())
            path = urlparse(image_url).path.lower()
            if not same_site(image_url) or Path(path).suffix not in IMAGE_EXTENSIONS:
                continue
            if any(word in path for word in ("logo", "icon", "banner", "placeholder")):
                continue
            found.setdefault(image_url, {
                "url": image_url,
                "alt": image.get("alt", "") if image else "",
            })
            break
    return list(found.values())


def safe_name(value: str) -> str:
    value = re.sub(r"[^a-zA-Z0-9._-]+", "-", value).strip("-._")
    return value[:100] or "product"


def extension_for(url: str, content_type: str) -> str:
    suffix = Path(urlparse(url).path).suffix.lower()
    if suffix in IMAGE_EXTENSIONS:
        return ".jpg" if suffix == ".jpeg" else suffix
    return {
        "image/jpeg": ".jpg", "image/png": ".png",
        "image/webp": ".webp", "image/avif": ".avif",
    }.get(content_type.split(";")[0].lower(), ".jpg")


def download_image(session: requests.Session, image_url: str, destination: Path):
    response = session.get(image_url, timeout=45, stream=True)
    response.raise_for_status()
    content_type = response.headers.get("Content-Type", "").lower()
    if not content_type.startswith("image/"):
        return False, f"пропуск: Content-Type={content_type or 'не указан'}"
    destination = destination.with_suffix(extension_for(image_url, content_type))
    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.exists() and destination.stat().st_size > 0:
        return True, f"уже есть: {destination}"
    total = 0
    with destination.open("wb") as output:
        for chunk in response.iter_content(chunk_size=65536):
            if chunk:
                output.write(chunk)
                total += len(chunk)
    if total < 2000:
        destination.unlink(missing_ok=True)
        return False, f"слишком маленький файл ({total} байт)"
    return True, f"сохранено: {destination} ({total:,} байт)"


def main() -> int:
    parser = argparse.ArgumentParser(description="Скачать фото шести групп лестниц серии 1.450.3-7.94")
    parser.add_argument("--download", action="store_true", help="действительно скачивать файлы")
    parser.add_argument("--output", default="awstroy-photos", help="папка результата")
    parser.add_argument("--delay", type=float, default=1.2, help="пауза между запросами")
    parser.add_argument("--limit", type=int, default=None, help="ограничить число товаров для теста")
    args = parser.parse_args()

    session = make_session()
    if not check_robots(session):
        print("[СТОП] robots.txt не разрешает обход категории или его не удалось проверить.")
        return 2

    products = discover_products(session, max(args.delay, 0.5), args.limit)
    if not products:
        print("[РЕЗУЛЬТАТ] Товары серии не найдены; возможно, изменилась разметка сайта.")
        return 1

    print(f"\nНайдено товаров серии: {len(products)}")
    output_dir = Path(args.output)
    rows = []
    downloaded = 0

    for number, product in enumerate(products, start=1):
        print(f"\n[{number}/{len(products)}] {product['family']} — {product['label']}")
        time.sleep(max(args.delay, 0.5))
        try:
            soup = get_soup(session, product["url"])
            heading = soup.select_one("h1.product_title, h1")
            title = heading.get_text(" ", strip=True) if heading else product["label"]
            images = extract_product_images(soup, product["url"])
            if not images:
                print("  [НЕТ ФОТО] Галерея не распознана.")
                continue

            slug = safe_name(urlparse(product["url"]).path.strip("/").split("/")[-1])
            for image_number, image in enumerate(images, start=1):
                filename = f"{slug}-{image_number:02d}"
                destination = output_dir / product["family"] / filename
                saved_path = ""
                status = "найдено (предварительный просмотр)"
                if args.download:
                    try:
                        ok, status = download_image(session, image["url"], destination)
                        if ok:
                            saved_path = str(destination)
                            downloaded += 1
                    except requests.RequestException as exc:
                        status = f"ошибка загрузки: {exc}"
                print(f"  - {status}")
                rows.append({
                    "family": product["family"], "product": title,
                    "product_url": product["url"], "image_url": image["url"],
                    "alt": image["alt"], "saved_file": saved_path, "status": status,
                })
        except requests.RequestException as exc:
            print(f"  [ОШИБКА СТРАНИЦЫ] {exc}")

    output_dir.mkdir(parents=True, exist_ok=True)
    manifest = output_dir / "manifest.csv"
    with manifest.open("w", newline="", encoding="utf-8-sig") as file:
        writer = csv.DictWriter(file, fieldnames=[
            "family", "product", "product_url", "image_url", "alt", "saved_file", "status"
        ])
        writer.writeheader()
        writer.writerows(rows)

    (output_dir / "SOURCE.txt").write_text(
        "Источник фотографий: АЛЬФАВОДОСТРОЙ\n"
        "https://awstroy.ru/category/lestnitsy-i-ograzhdeniya/\n\n"
        "Фотографии собраны со страниц товаров серии 1.450.3-7.94.\n"
        "При использовании материалов указывать прямую ссылку на страницу "
        "соответствующего товара на awstroy.ru.\n"
        "Разрешение на использование фотографий подтверждено пользователем. "
        "Ссылки на исходные страницы сохранены в manifest.csv.\n",
        encoding="utf-8",
    )
    print("\n--- ИТОГО ---")
    print(f"Товаров обработано: {len(products)}")
    print(f"Фотографий в отчёте: {len(rows)}")
    print(f"Скачано/уже имелось: {downloaded}")
    print(f"Отчёт: {manifest}")
    if not args.download:
        print("Для загрузки файлов повторите запуск с --download.")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except KeyboardInterrupt:
        print("\nОстановлено пользователем.", file=sys.stderr)
        raise SystemExit(130)
