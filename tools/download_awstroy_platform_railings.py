#!/usr/bin/env python3
"""Сбор оригинальных изображений товарных галерей ограждений площадок AWСтрой.
Обходит только согласованную категорию, марки серии 1.450.3-7.94.
Сначала сохраняет все найденные оригиналы и manifest; фото/чертёж размечаются после проверки.
"""
from __future__ import annotations
import csv, hashlib, json, re, time
from pathlib import Path
from urllib.parse import urlparse, urldefrag
from urllib.robotparser import RobotFileParser
from playwright.sync_api import sync_playwright

CATEGORY = "https://awstroy.ru/category/ograzhdeniya-dlya-ploshchadok/"
DOMAIN = "awstroy.ru"
SERIES = ("1.450.3-7.94", "1-450-3-7-94")
FAMILY_RE = re.compile(r"(?<![A-Z])(OPBG|OPTG|OPBH|OPTH)(?![A-Z])", re.I)
IMAGE_RE = re.compile(r"\.(?:jpe?g|png|webp|avif)(?:$|[?#])", re.I)

def clean(url):
    return urldefrag(url)[0].rstrip("/")

def same_site(url):
    host=(urlparse(url).hostname or "").lower()
    return host == DOMAIN or host.endswith("." + DOMAIN)

def robots_ok(context):
    r=context.request.get("https://awstroy.ru/robots.txt", timeout=30000)
    if not r.ok:
        raise RuntimeError(f"robots.txt HTTP {r.status}")
    rp=RobotFileParser(); rp.parse(r.text().splitlines())
    ua="Mozilla/5.0 SeriesRailingsAssetCollector/1.0"
    if not rp.can_fetch(ua, CATEGORY):
        raise RuntimeError("robots.txt запрещает обход категории")
    return True

def discover(page):
    queue=[CATEGORY]; visited=set(); products={}
    while queue:
        url=clean(queue.pop(0))
        if url in visited: continue
        visited.add(url)
        print("[CATEGORY]",url,flush=True)
        page.goto(url,wait_until="domcontentloaded",timeout=90000)
        page.wait_for_timeout(1000)
        data=page.locator("body").evaluate("""body => ({
          links:[...body.querySelectorAll('a[href*="/product/"]')].map(a=>{
            const im=a.querySelector('img');
            return {url:a.href,label:[a.innerText,a.title,im?.alt].filter(Boolean).join(' ')};
          }),
          next:[...document.querySelectorAll('a[href]')].map(a=>({href:a.href,rel:a.rel||''})).filter(x=>{
            const u=new URL(x.href,location.href);
            const sameCategory=u.origin===location.origin &&
              u.pathname.replace(/\\/+$/,'')===location.pathname.replace(/\\/+$/,'');
            return sameCategory && (/[?&]page=\\d+/i.test(u.search) || /(?:^|\\s)next(?:\\s|$)/i.test(x.rel));
          }).map(x=>x.href)
        })""")
        for item in data["links"]:
            href=clean(item["url"]); label=item["label"] or ""
            if not same_site(href): continue
            family=FAMILY_RE.search(label+" "+href)
            if family and (any(s in label for s in SERIES) or any(s in href.lower() for s in SERIES) or "ograzhden" in href.lower()):
                products.setdefault(href,{"url":href,"label":label,"family":family.group(1).upper()})
        for nxt in data["next"]:
            nxt=clean(nxt)
            if same_site(nxt) and "/category/" in nxt and nxt not in visited and nxt not in queue:
                queue.append(nxt)
        time.sleep(1)
    return list(products.values())

def extract_gallery(page, product_url):
    # One record per physical gallery slide. Prefer the original linked/zoom image;
    # do not add thumbnail, srcset and full-size variants as separate slides.
    return page.locator("body").evaluate("""() => {
      const selectors = '.woocommerce-product-gallery, .product-gallery, .product-images, [class*="product-gallery"]';
      const root = document.querySelector(selectors) || document.body;
      const out = [], seen = new Set();
      for (const img of root.querySelectorAll('img')) {
        const a = img.closest('a[href]');
        const candidates = [
          a?.href,
          img.getAttribute('data-large_image'),
          img.getAttribute('data-large-image'),
          img.getAttribute('data-zoom-image'),
          img.getAttribute('data-full'),
          img.getAttribute('data-original'),
          img.getAttribute('data-src'),
          img.currentSrc,
          img.src
        ];
        let url = '';
        for (const raw of candidates) {
          if (!raw) continue;
          try {
            const u = new URL(raw, location.href);
            if (/^https?:$/.test(u.protocol) && /\\.(jpe?g|png|webp|avif)(?:$|[?#])/i.test(u.pathname)) {
              url = u.href.split('#')[0];
              break;
            }
          } catch {}
        }
        if (!url || seen.has(url)) continue;
        seen.add(url);
        out.push({url, alt: img.alt || img.title || '', source: 'gallery-slide'});
      }
      return out;
    }""")

def download(context, item, target, referer, url_cache, content_cache):
    if item["url"] in url_cache:
        return url_cache[item["url"]], 0
    r=context.request.get(item["url"],headers={"Referer":referer},timeout=60000)
    if not r.ok: raise RuntimeError("HTTP "+str(r.status))
    ctype=r.headers.get("content-type","").lower()
    body=r.body()
    if not ctype.startswith("image/") or len(body)<4000: raise RuntimeError("неполный/не image ответ")
    ext=Path(urlparse(item["url"]).path).suffix.lower()
    if ext not in (".jpg",".jpeg",".png",".webp",".avif"):
        ext={ "image/jpeg":".jpg","image/png":".png","image/webp":".webp","image/avif":".avif" }.get(ctype.split(";")[0],".jpg")
    digest=hashlib.sha256(body).hexdigest()
    if digest in content_cache:
        path=content_cache[digest]
    else:
        path=target.with_name(target.stem+"-"+digest[:12]+ext)
        path.parent.mkdir(parents=True,exist_ok=True)
        if not path.exists(): path.write_bytes(body)
        content_cache[digest]=str(path)
    url_cache[item["url"]]=str(path)
    return str(path),len(body)

def main():
    import argparse
    ap=argparse.ArgumentParser()
    ap.add_argument("--output",default="awstroy-platform-railings")
    ap.add_argument("--limit",type=int,default=0)
    args=ap.parse_args()
    out=Path(args.output); out.mkdir(parents=True,exist_ok=True)
    rows=[]; failures=[]; downloaded_url_cache={}; downloaded_content_cache={}
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True)
        context=browser.new_context(viewport={"width":1440,"height":1000},user_agent="Mozilla/5.0 SeriesRailingsAssetCollector/1.0")
        robots_ok(context)
        page=context.new_page(); page.set_default_timeout(20000)
        products=discover(page)
        if args.limit: products=products[:args.limit]
        print("PRODUCT_PAGES",len(products),flush=True)
        for i,product in enumerate(products,1):
            try:
                page.goto(product["url"],wait_until="domcontentloaded",timeout=90000)
                page.wait_for_timeout(1200)
                title=page.locator("h1.product_title,h1").first.inner_text(timeout=8000)
                body=page.locator("body").inner_text(timeout=8000)
                family=FAMILY_RE.search(title+" "+product["url"]+" "+body[:5000])
                if not family or not any(s in body for s in SERIES):
                    print("[SKIP non-series]",product["url"],flush=True); continue
                family=family.group(1).upper()
                images=extract_gallery(page,product["url"])
                images=[x for x in images if same_site(x["url"]) and IMAGE_RE.search(urlparse(x["url"]).path)]
                # Keep linked/full originals; exclude obvious theme assets and generated thumbnails.
                filtered=[]
                for x in images:
                    path=urlparse(x["url"]).path.lower()
                    if any(v in path for v in ("logo","icon","banner","placeholder","/thumb/")): continue
                    if re.search(r"-\\d{2,4}x\\d{2,4}(?=\\.)",path): continue
                    filtered.append(x)
                print(f"[{i}/{len(products)}] {family} | {title} | gallery candidates {len(filtered)}",flush=True)
                slug=re.sub(r"[^a-zA-Z0-9_-]+","-",urlparse(product["url"]).path.strip("/").split("/")[-1])[:90]
                for n,item in enumerate(filtered,1):
                    try:
                        saved,size=download(context,item,out/"assets"/f"{family}-{slug}-{n:02d}",product["url"],downloaded_url_cache,downloaded_content_cache)
                        status="saved"
                    except Exception as exc:
                        saved="";size=0;status="ERROR: "+str(exc)
                        failures.append({"product_url":product["url"],"image_url":item["url"],"error":str(exc)})
                    rows.append({"family":family,"product":title,"product_url":product["url"],"image_url":item["url"],"alt":item["alt"],"source":item["source"],"saved_file":saved,"bytes":size,"status":status,"gallery_position":n,"role_candidate":("shared-photo-1" if n==1 else "shared-photo-2" if n==2 else "product-drawing" if n==3 else "unexpected-extra-image")})
                time.sleep(1.2)
            except Exception as exc:
                failures.append({"product_url":product["url"],"error":str(exc)})
                print("[PRODUCT ERROR]",product["url"],str(exc),flush=True)
        browser.close()
    with (out/"manifest.csv").open("w",newline="",encoding="utf-8-sig") as f:
        w=csv.DictWriter(f,fieldnames=["family","product","product_url","image_url","alt","source","saved_file","bytes","status","gallery_position","role_candidate"])
        w.writeheader();w.writerows(rows)
    (out/"errors.json").write_text(json.dumps(failures,ensure_ascii=False,indent=2),encoding="utf-8")
    shared=[]
    for role in ("shared-photo-1","shared-photo-2"):
        candidates=[r for r in rows if r["role_candidate"]==role and r["status"]=="saved"]
        shared.append({"role":role,"source_urls":sorted({r["image_url"] for r in candidates}),"content_files":sorted({r["saved_file"] for r in candidates})})
    (out/"shared-photos-audit.json").write_text(json.dumps(shared,ensure_ascii=False,indent=2),encoding="utf-8")
    drawing_rows=[r for r in rows if r["role_candidate"]=="product-drawing" and r["status"]=="saved"]
    (out/"product-drawings-audit.json").write_text(json.dumps(drawing_rows,ensure_ascii=False,indent=2),encoding="utf-8")
    (out/"SOURCE.txt").write_text("Источник: "+CATEGORY+"\nТолько галереи карточек ограждений серии 1.450.3-7.94 (ОПБГ/ОПТГ/ОПБХ/ОПТХ).\nОдинаковые исходные URL переиспользуются без повторного скачивания. Повторяющиеся изображения отмечаются как кандидаты общей фотографии; уникальные — как кандидаты индивидуальных чертежей. Перед подключением в каталог проверить назначение визуально.\n",encoding="utf-8")
    shared1=sum(r["role_candidate"]=="shared-photo-1" for r in rows)
    shared2=sum(r["role_candidate"]=="shared-photo-2" for r in rows)
    drawings=sum(r["role_candidate"]=="product-drawing" for r in rows)
    print(f"COMPLETE product_pages={len(products)} images={len(rows)} shared_photo_1={shared1} shared_photo_2={shared2} drawings={drawings} errors={len(failures)} output={out}",flush=True)
    if not products or not rows: return 1
    if any(r["role_candidate"]=="unexpected-extra-image" for r in rows):
        print("WARNING: found extra gallery images; verify before wiring product pages",flush=True)
    return 0
if __name__=="__main__":
    raise SystemExit(main())
