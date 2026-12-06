#!/usr/bin/env python3
"""Collect product photos, drawing images and documentation for OLG/OLH railings.

Source: AWStroy category ograzhdeniya-dlya-lestnits.
Requires Python 3.10+, Playwright and Chromium.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import re
import time
from pathlib import Path
from urllib.parse import urlparse, urldefrag
from urllib.robotparser import RobotFileParser

from playwright.sync_api import sync_playwright

CATEGORY_URL = "https://awstroy.ru/category/ograzhdeniya-dlya-lestnits/"
DOMAIN = "awstroy.ru"
SERIES_MARKERS = ("1.450.3-7.94", "1-450-3-7-94")
FAMILY_RE = re.compile(r"\b(ОЛГ|ОЛХ)\b", re.I)
IMAGE_RE = re.compile(r"\.(?:jpe?g|png|webp|avif|gif)(?:$|[?#])", re.I)
DOCUMENT_RE = re.compile(r"\.(?:pdf|dwg|dxf|zip|rar|docx?)(?:$|[?#])", re.I)
UA = "Mozilla/5.0 SeriesRailingsAssetCollector/1.0"


def clean(url: str) -> str:
    return urldefrag(url)[0].rstrip("/")


def same_site(url: str) -> bool:
    host = (urlparse(url).hostname or "").lower()
    return host == DOMAIN or host.endswith("." + DOMAIN)


def family_from(text: str) -> str | None:
    match = FAMILY_RE.search(text.upper())
    return match.group(1).upper() if match else None


def check_robots(context) -> None:
    response = context.request.get("https://awstroy.ru/robots.txt", timeout=30000)
    if not response.ok:
        raise RuntimeError(f"Cannot verify robots.txt: HTTP {response.status}")
    parser = RobotFileParser()
    parser.parse(response.text().splitlines())
    if not parser.can_fetch(UA, CATEGORY_URL):
        raise RuntimeError("robots.txt disallows crawling the railing category")


def discover_products(page, limit: int):
    queue = [CATEGORY_URL]
    visited, found = set(), {}
    while queue:
        url = clean(queue.pop(0))
        if url in visited:
            continue
        visited.add(url)
        print("[CATEGORY]", url, flush=True)
        page.goto(url, wait_until="domcontentloaded", timeout=90000)
        page.wait_for_timeout(1000)
        # Some AWStroy category pages expose a "Показать все" control instead
        # of a conventional next-page link. Expand it before reading the cards.
        try:
            show_all = page.get_by_text("Показать все", exact=False).first
            if show_all.is_visible(timeout=1200):
                show_all.click(timeout=5000)
                page.wait_for_timeout(1400)
        except Exception:
            pass
        data = page.locator("body").evaluate("""body => {
          const productLinks = [...body.querySelectorAll('a[href*="/product/"]')];
          const pagination = [...document.querySelectorAll('a[href]')].filter(a => {
            const p = a.closest('[class*="pagination"],[id*="pagination"],.nav-links,.page-numbers');
            return !!p || a.rel.split(/\\s+/).includes('next');
          });
          return {
            links: productLinks.map(a => {
              const img=a.querySelector('img');
              return {url:a.href, text:[a.innerText,a.title,img?.alt].filter(Boolean).join(' ')};
            }),
            next: pagination.map(a=>a.href)
          };
        }""")
        for item in data["links"]:
            href = clean(item["url"])
            family = family_from(item["text"] + " " + href)
            if same_site(href) and family and ("1-450-3-7-94" in href.lower() or "1.450.3-7.94" in item["text"]):
                found.setdefault(href, {"url": href, "family": family, "label": item["text"]})
        for nxt in data["next"]:
            nxt = clean(nxt)
            if same_site(nxt) and "/category/" in nxt and nxt not in visited and nxt not in queue:
                queue.append(nxt)
        if limit and len(found) >= limit:
            break
        time.sleep(0.8)
    return list(found.values())[:limit] if limit else list(found.values())


def collect_assets(page):
    # Scroll to trigger lazy loading; inspect gallery and documentation tabs/blocks.
    page.evaluate("""async () => {
      const wait=ms=>new Promise(r=>setTimeout(r,ms));
      let previous=0;
      for(let i=0;i<14;i++){ window.scrollTo(0,document.body.scrollHeight); await wait(350);
        const h=document.body.scrollHeight; if(h===previous) break; previous=h; }
      window.scrollTo(0,0); await wait(350);
    }""")
    return page.evaluate("""() => {
      const images=[], docs=[];
      const add=(arr,url,source,label='')=>{
        if(!url) return;
        try { const u=new URL(url,location.href); if(['http:','https:'].includes(u.protocol))
          arr.push({url:u.href,source,label:label||''}); } catch {}
      };
      const roots=[...document.querySelectorAll('.woocommerce-product-gallery,.product-gallery,.product-images,.woocommerce-tabs,.woocommerce-Tabs-panel,[id*="tab"],main,#primary,.site-main')];
      const root=[...new Set(roots)];
      for(const el of root){
        for(const im of el.querySelectorAll('img')){
          const label=im.alt||im.title||'';
          add(images,im.currentSrc,'img-current',label); add(images,im.src,'img-src',label);
          for(const a of ['data-src','data-lazy-src','data-original','data-large_image','data-large-image','data-zoom-image','data-full','data-image'])
            add(images,im.getAttribute(a),'img-'+a,label);
          if(im.srcset) for(const x of im.srcset.split(',')) add(images,x.trim().split(/\\s+/)[0],'srcset',label);
          const link=im.closest('a[href]'); if(link) add(images,link.href,'image-link',label);
        }
        for(const a of el.querySelectorAll('a[href]')){
          const label=[a.innerText,a.title,a.getAttribute('aria-label')].filter(Boolean).join(' ').trim();
          if(/\\.(?:jpe?g|png|webp|avif|gif)(?:$|[?#])/i.test(a.href)) add(images,a.href,'linked-image',label);
          if(/\\.(?:pdf|dwg|dxf|zip|rar|docx?)(?:$|[?#])/i.test(a.href)) add(docs,a.href,'documentation-link',label);
        }
      }
      // Capture image resources loaded by the product page as a fallback.
      for(const r of performance.getEntriesByType('resource'))
        if(r.initiatorType==='img') add(images,r.name,'performance-img','');
      return {images,docs};
    }""") 


def fetch_image(context, item, target: Path, referer: str):
    response = context.request.get(item["url"], headers={"Referer": referer}, timeout=60000)
    if not response.ok:
        raise RuntimeError(f"HTTP {response.status}")
    body = response.body()
    ctype = response.headers.get("content-type", "").lower()
    if not ctype.startswith("image/") or len(body) < 3000:
        raise RuntimeError(f"Not a usable image ({ctype}, {len(body)} bytes)")
    digest = hashlib.sha256(body).hexdigest()
    ext = ".jpg" if body.startswith(b"\\xff\\xd8\\xff") else ".png" if body.startswith(b"\\x89PNG") else ".webp" if body[8:12] == b"WEBP" else Path(urlparse(item["url"]).path).suffix.lower()
    if ext not in (".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif"):
        ext = ".img"
    target = target.with_name(target.stem + "-" + digest[:12] + ext)
    target.parent.mkdir(parents=True, exist_ok=True)
    if not target.exists():
        target.write_bytes(body)
    return str(target), digest, len(body)


def fetch_document(context, item, target: Path, referer: str):
    response = context.request.get(item["url"], headers={"Referer": referer}, timeout=60000)
    if not response.ok:
        raise RuntimeError(f"HTTP {response.status}")
    body = response.body()
    if len(body) < 1000:
        raise RuntimeError(f"Document too small ({len(body)} bytes)")
    ext = Path(urlparse(item["url"]).path).suffix.lower() or ".bin"
    digest = hashlib.sha256(body).hexdigest()
    target = target.with_name(target.stem + "-" + digest[:12] + ext)
    target.parent.mkdir(parents=True, exist_ok=True)
    if not target.exists():
        target.write_bytes(body)
    return str(target), digest, len(body)


def main():
    ap = argparse.ArgumentParser(description="Collect AWStroy railing assets for OLG/OLH")
    ap.add_argument("--output", default="awstroy-railings-assets")
    ap.add_argument("--limit", type=int, default=0, help="test first N product cards; 0 = all")
    ap.add_argument("--delay", type=float, default=0.8)
    args = ap.parse_args()
    out = Path(args.output)
    out.mkdir(parents=True, exist_ok=True)
    image_rows, doc_rows, errors = [], [], []
    image_hashes = {}
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 1440, "height": 1000}, user_agent=UA)
        page = context.new_page()
        check_robots(context)
        products = discover_products(page, args.limit)
        print(f"PRODUCTS_DISCOVERED={len(products)}", flush=True)
        if not products:
            raise RuntimeError("No OLG/OLH product cards found; refusing an empty success.")
        if not args.limit and len(products) != 48:
            raise RuntimeError(f"Expected 48 product cards, discovered {len(products)}; refusing an incomplete archive.")
        for index, product in enumerate(products, 1):
            try:
                page.goto(product["url"], wait_until="domcontentloaded", timeout=90000)
                page.wait_for_timeout(1200)
                title = page.locator("h1.product_title,h1").first.inner_text(timeout=7000)
                body_text = page.locator("body").inner_text(timeout=7000)
                family = family_from(title + " " + product["url"] + " " + body_text[:3000])
                if family not in ("ОЛГ", "ОЛХ") or not any(s in body_text for s in SERIES_MARKERS):
                    print("[SKIP NONMATCH]", product["url"], flush=True)
                    continue
                angle_match = re.search(r"\b(45|60)\b", title + " " + product["url"])
                angle = angle_match.group(1) if angle_match else ""
                assets = collect_assets(page)
                # Deduplicate exact URLs within each product before downloading.
                unique_images = {x["url"]: x for x in assets["images"] if same_site(x["url"]) and IMAGE_RE.search(urlparse(x["url"]).path)}
                unique_docs = {x["url"]: x for x in assets["docs"] if same_site(x["url"]) and DOCUMENT_RE.search(urlparse(x["url"]).path)}
                slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", urlparse(product["url"]).path.strip("/").split("/")[-1])[:90]
                print(f"[{index}/{len(products)}] {family} {angle} | images={len(unique_images)} docs={len(unique_docs)} | {title}", flush=True)
                for n, item in enumerate(unique_images.values(), 1):
                    row = {"family": family, "angle": angle, "product": title, "product_url": product["url"],
                           "asset_url": item["url"], "source": item["source"], "label": item["label"],
                           "saved_file": "", "sha256": "", "bytes": 0, "duplicate_of": "", "status": ""}
                    try:
                        saved, digest, size = fetch_image(context, item, out / "images" / family / (angle or "unknown") / f"{slug}-{n:02d}", product["url"])
                        row.update(saved_file=saved, sha256=digest, bytes=size, status="downloaded")
                        if digest in image_hashes:
                            row["duplicate_of"] = image_hashes[digest]
                        else:
                            image_hashes[digest] = saved
                    except Exception as exc:
                        row["status"] = "ERROR: " + str(exc)
                        errors.append({"product_url": product["url"], "asset_url": item["url"], "error": str(exc)})
                    image_rows.append(row)
                for n, item in enumerate(unique_docs.values(), 1):
                    row = {"family": family, "angle": angle, "product": title, "product_url": product["url"],
                           "asset_url": item["url"], "label": item["label"], "saved_file": "", "sha256": "",
                           "bytes": 0, "duplicate_of": "", "status": ""}
                    try:
                        saved, digest, size = fetch_document(context, item, out / "documents" / family / (angle or "unknown") / f"{slug}-{n:02d}", product["url"])
                        row.update(saved_file=saved, sha256=digest, bytes=size, status="downloaded")
                    except Exception as exc:
                        row["status"] = "ERROR: " + str(exc)
                        errors.append({"product_url": product["url"], "asset_url": item["url"], "error": str(exc)})
                    doc_rows.append(row)
                time.sleep(max(args.delay, 0.5))
            except Exception as exc:
                errors.append({"product_url": product["url"], "error": "CARD ERROR: " + str(exc)})
                print("[CARD ERROR]", product["url"], str(exc), flush=True)
                continue
        browser.close()
    def write_csv(path, rows, fields):
        with path.open("w", newline="", encoding="utf-8-sig") as f:
            writer = csv.DictWriter(f, fieldnames=fields); writer.writeheader(); writer.writerows(rows)
    write_csv(out / "images-manifest.csv", image_rows,
              ["family","angle","product","product_url","asset_url","source","label","saved_file","sha256","bytes","duplicate_of","status"])
    write_csv(out / "documents-manifest.csv", doc_rows,
              ["family","angle","product","product_url","asset_url","label","saved_file","sha256","bytes","duplicate_of","status"])
    (out / "errors.json").write_text(json.dumps(errors, ensure_ascii=False, indent=2), encoding="utf-8")
    (out / "SOURCE.txt").write_text(
        "Источник: AWСтрой, категория ограждений для лестниц.\n"
        + CATEGORY_URL + "\n"
        + "Сохраняйте ссылку на карточку товара AWСтрой при использовании материалов.\\n"
        + "Назначение изображений (фото/чертёж) требует визуальной проверки по самим файлам; скрипт не назначает тип автоматически.\\n",
        encoding="utf-8")
    print(f"COMPLETE products={len(products)} image_rows={len(image_rows)} document_rows={len(doc_rows)} errors={len(errors)} output={out}", flush=True)
    family_counts = {family: sum(1 for p in products if p["family"] == family) for family in ("ОЛГ", "ОЛХ")}
    print(f"FAMILY_COUNTS={family_counts}", flush=True)
    if not args.limit and (len(products) != 48 or family_counts != {"ОЛГ": 24, "ОЛХ": 24}):
        raise RuntimeError(f"Unexpected product distribution: {family_counts}; expected 24 OЛГ + 24 OЛХ.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
