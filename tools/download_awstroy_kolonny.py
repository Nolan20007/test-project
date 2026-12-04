#!/usr/bin/env python3
"""Collect original AWStroy photos and drawings for all KG/KX columns."""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import re
import time
from pathlib import Path
from urllib.parse import urlparse
from urllib.robotparser import RobotFileParser

from playwright.sync_api import sync_playwright

BASE = "https://awstroy.ru/product/kolonna-{slug}-{height}-seriya-1-450-3-7-94/"
HEIGHTS = tuple(range(12, 79, 6))
FAMILIES = (("КГ", "kg"), ("КХ", "kkh"))
UA = "Mozilla/5.0 Series14503ColumnAssetCollector/1.0"


def check_robots(request):
    response = request.get("https://awstroy.ru/robots.txt", timeout=30000)
    if not response.ok:
        raise RuntimeError(f"robots.txt HTTP {response.status}")
    parser = RobotFileParser()
    parser.parse(response.text().splitlines())
    if not parser.can_fetch(UA, "https://awstroy.ru/product/"):
        raise RuntimeError("robots.txt disallows product pages")


def collect_images(page):
    page.evaluate("""async () => {
      const wait=ms=>new Promise(r=>setTimeout(r,ms));
      for(let i=0;i<4;i++){ window.scrollTo(0,document.body.scrollHeight); await wait(300); }
      window.scrollTo(0,0); await wait(300);
    }""")
    raw = page.evaluate("""() => {
      const out=[];
      const add=(url,alt='',source='')=>{ if(!url || typeof url!=='string') return; try {
        const u=new URL(url,location.href);
        if(['http:','https:'].includes(u.protocol)) out.push({url:u.href,alt:alt||'',source});
      } catch {} };
      for(const img of document.querySelectorAll('img')){
        const alt=img.alt||img.title||'';
        add(img.currentSrc,alt,'img-current'); add(img.src,alt,'img-src');
        for(const attr of ['data-src','data-lazy-src','data-original','data-large_image','data-large-image','data-zoom-image','data-full','data-image'])
          add(img.getAttribute(attr),alt,'img-'+attr);
        if(img.srcset) for(const entry of img.srcset.split(',')) add(entry.trim().split(/\\s+/)[0],alt,'img-srcset');
        const picture=img.closest('picture');
        if(picture) for(const source of picture.querySelectorAll('source[srcset]'))
          for(const entry of source.srcset.split(',')) add(entry.trim().split(/\\s+/)[0],alt,'picture-srcset');
        const link=img.closest('a[href]'); if(link) add(link.href,alt,'image-link');
      }
      for(const a of document.querySelectorAll('a[href]'))
        if(/\\.(?:jpe?g|png|webp|avif|gif)(?:$|[?#])/i.test(a.href)) add(a.href,a.title||a.innerText||'','linked-image');
      for(const entry of performance.getEntriesByType('resource'))
        if(entry.initiatorType==='img') add(entry.name,'','performance-img');
      return {images:out,imageCount:document.images.length};
    }""")
    seen=set()
    result=[]
    for item in raw["images"]:
        url=item["url"]
        if url in seen or not re.search(r"\.(?:jpe?g|png|webp|avif|gif)(?:$|[?#])",url,re.I):
            continue
        seen.add(url)
        path=urlparse(url).path.lower()
        if any(x in path for x in ("logo","icon","banner","placeholder","/thumb/","/avatar/")):
            continue
        try:
            dims=page.evaluate("""url=>new Promise(resolve=>{const im=new Image(),t=setTimeout(()=>resolve([0,0]),6000);
              im.onload=()=>{clearTimeout(t);resolve([im.naturalWidth,im.naturalHeight])};
              im.onerror=()=>{clearTimeout(t);resolve([0,0])}; im.src=url;})""",url)
            if dims[0]>=250 and dims[1]>=180:
                item["width"],item["height"]=dims
                result.append(item)
        except Exception:
            pass
    if not result:
        print(f"[IMAGE DEBUG] document.images={raw['imageCount']} candidates={len(raw['images'])} url={page.url}",flush=True)
        for item in raw["images"][:20]:
            print("[IMAGE CANDIDATE]",item.get("source"),item["url"],item.get("alt",""),flush=True)
    return result


def image_extension(body: bytes, source_url: str) -> str:
    if body.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if body.startswith(b"\x89PNG"):
        return ".png"
    if body[8:12] == b"WEBP":
        return ".webp"
    suffix=Path(urlparse(source_url).path).suffix.lower()
    if suffix in (".jpg",".jpeg",".png",".webp"):
        return ".jpg" if suffix==".jpeg" else suffix
    raise RuntimeError("unsupported image format")


def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--output",default="awstroy-kolonny")
    ap.add_argument("--delay",type=float,default=0.8)
    args=ap.parse_args()
    out=Path(args.output)
    out.mkdir(parents=True,exist_ok=True)
    rows=[]
    failures=[]
    saved_by_hash={}

    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True)
        context=browser.new_context(viewport={"width":1440,"height":1000},user_agent=UA)
        check_robots(context.request)
        page=context.new_page()
        products=[(family,slug,height) for family,slug in FAMILIES for height in HEIGHTS]
        for index,(family,slug,height) in enumerate(products,1):
            url=BASE.format(slug=slug,height=height)
            model=f"{family}-{height}"
            try:
                response=page.goto(url,wait_until="domcontentloaded",timeout=90000)
                if response is None or response.status>=400:
                    raise RuntimeError(f"product page HTTP {response.status if response else 'no response'}")
                page.wait_for_timeout(1200)
                title=page.locator("h1").first.inner_text(timeout=10000)
                body_text=page.locator("body").inner_text(timeout=10000)
                if family not in title.upper() or str(height) not in title or "1.450.3-7.94" not in body_text:
                    raise RuntimeError(f"product identity/series check failed: {title!r}")
                images=collect_images(page)
                if not images:
                    raise RuntimeError("no qualifying original images found")
                print(f"[{index}/{len(products)}] {title}: {len(images)} image candidates",flush=True)
                for number,item in enumerate(images,1):
                    image_response=context.request.get(item["url"],headers={"Referer":url},timeout=60000)
                    if not image_response.ok:
                        raise RuntimeError(f"image HTTP {image_response.status}: {item['url']}")
                    data=image_response.body()
                    content_type=image_response.headers.get("content-type","").lower()
                    if not content_type.startswith("image/") or len(data)<4000:
                        raise RuntimeError(f"invalid image response ({content_type}, {len(data)} bytes)")
                    digest=hashlib.sha256(data).hexdigest()
                    if digest not in saved_by_hash:
                        ext=image_extension(data,item["url"])
                        filename=f"{slug}-{height}-{digest[:12]}{ext}"
                        (out/filename).write_bytes(data)
                        saved_by_hash[digest]=filename
                    filename=saved_by_hash[digest]
                    alt=item.get("alt","")
                    kind="drawing" if re.search(r"черт|схем|drawing|чертеж",alt,re.I) else "photo_or_unclassified"
                    rows.append({
                        "family":family,"model":model,"product_url":url,
                        "image_url":item["url"],"alt":alt,"source":item.get("source",""),
                        "width":item["width"],"height":item["height"],
                        "sha256":digest,"saved_file":filename,"kind_hint":kind,
                        "duplicate_content":sum(1 for row in rows if row["sha256"]==digest)>0,
                        "bytes":len(data)
                    })
                time.sleep(args.delay)
            except Exception as exc:
                failures.append({"model":model,"url":url,"error":str(exc)})
                print("[ERROR]",model,url,str(exc),flush=True)
        browser.close()

    fields=["family","model","product_url","image_url","alt","source","width","height","sha256","saved_file","kind_hint","duplicate_content","bytes"]
    with (out/"manifest.csv").open("w",newline="",encoding="utf-8-sig") as file:
        writer=csv.DictWriter(file,fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)
    (out/"errors.json").write_text(json.dumps(failures,ensure_ascii=False,indent=2),encoding="utf-8")
    (out/"SOURCE.txt").write_text(
        "Источник: оригинальные товарные галереи AWСтрой, серия 1.450.3-7.94.\n"
        "Один и тот же бинарный файл сохраняется один раз; manifest.csv связывает его со всеми исходными карточками.\n"
        "kind_hint — только подсказка по alt, не окончательная классификация фотографии/чертежа.\n"
        "Файлы не подключаются к сайту автоматически. Сначала проверить manifest и изображения вручную.\n",
        encoding="utf-8")
    print(f"COMPLETE products={len(products)} images={len(rows)} unique_files={len(saved_by_hash)} failures={len(failures)}",flush=True)
    if len(products)!=24 or failures or not rows:
        raise SystemExit(1)


if __name__=="__main__":
    main()
