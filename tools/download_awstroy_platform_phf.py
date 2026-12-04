#!/usr/bin/env python3
"""Collect original PHF product photos and drawings from AWStroy galleries."""
from __future__ import annotations
import argparse, csv, hashlib, re, time
from pathlib import Path
from urllib.parse import urlparse
from urllib.robotparser import RobotFileParser
from playwright.sync_api import sync_playwright

BASE = "https://awstroy.ru/product/ploshchadka-phf-{length}-{width}-seriya-1-450-3-7-94/"
LENGTHS = (9, 12, 15, 18, 21, 24, 30, 36, 42, 48, 54, 60)
WIDTHS = (7, 9)
UA = "Mozilla/5.0 SeriesPlatformCollector/1.0"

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
      let last=0;
      for(let i=0;i<10;i++){ window.scrollTo(0,document.body.scrollHeight); await wait(350);
        const h=document.body.scrollHeight; if(h===last) break; last=h; }
      window.scrollTo(0,0); await wait(300);
    }""")
    raw = page.evaluate("""() => {
      const out=[];
      const add=(url,alt='',source='')=>{ if(!url) return; try {
        const u=new URL(url,location.href); if(u.hostname!=='awstroy.ru' && !u.hostname.endsWith('.awstroy.ru')) return;
        out.push({url:u.href,alt,source});
      } catch {} };
      const roots=[...document.querySelectorAll('.woocommerce-product-gallery, .product, main, #primary')];
      const root=roots[0]||document.body;
      for(const img of root.querySelectorAll('img')){
        const alt=img.alt||img.title||'';
        add(img.currentSrc,alt,'current'); add(img.src,alt,'src');
        for(const a of ['data-src','data-large_image','data-large-image','data-zoom-image','data-full','data-original'])
          add(img.getAttribute(a),alt,a);
        if(img.srcset) for(const x of img.srcset.split(',')) add(x.trim().split(/\\s+/)[0],alt,'srcset');
        const a=img.closest('a[href]'); if(a) add(a.href,alt,'anchor');
      }
      for(const a of root.querySelectorAll('a[href]')){
        if(/\\.(jpe?g|png|webp|avif)(?:$|[?#])/i.test(a.href)) add(a.href,a.title||a.innerText||'','linked');
      }
      for(const e of performance.getEntriesByType('resource')) if(e.initiatorType==='img') add(e.name,'','resource');
      return out;
    }""")
    seen=set(); result=[]
    for item in raw:
        url=item["url"]
        if url in seen or not re.search(r"\\.(jpe?g|png|webp|avif)(?:$|[?#])",url,re.I): continue
        path=urlparse(url).path.lower()
        if any(x in path for x in ("logo","icon","banner","placeholder","/thumb/")): continue
        if re.search(r"-\\d{2,4}x\\d{2,4}(?=\\.)",path): continue
        seen.add(url)
        try:
            dims=page.evaluate("""url=>new Promise(resolve=>{const im=new Image(),t=setTimeout(()=>resolve([0,0]),10000);
              im.onload=()=>{clearTimeout(t);resolve([im.naturalWidth,im.naturalHeight])};
              im.onerror=()=>{clearTimeout(t);resolve([0,0])}; im.src=url;})""",url)
            if dims[0]>=500 and dims[1]>=300:
                item["width"],item["height"]=dims
                result.append(item)
        except Exception: pass
    return result

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--output",default="awstroy-phf")
    args=ap.parse_args()
    out=Path(args.output); out.mkdir(parents=True,exist_ok=True)
    rows=[]; failures=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True)
        context=browser.new_context(viewport={"width":1440,"height":1000},user_agent=UA)
        check_robots(context.request)
        page=context.new_page()
        products=[(l,w) for l in LENGTHS for w in WIDTHS]
        for i,(length,width) in enumerate(products,1):
            url=BASE.format(length=length,width=width)
            try:
                page.goto(url,wait_until="domcontentloaded",timeout=90000)
                page.wait_for_timeout(900)
                title=page.locator("h1").first.inner_text(timeout=8000)
                if "ПХФ" not in title.upper() or "1.450.3-7.94" not in page.locator("body").inner_text(timeout=8000):
                    raise RuntimeError("Product page identity/series check failed")
                images=collect_images(page)
                print(f"[{i}/{len(products)}] {title}: {len(images)} original images",flush=True)
                slug=f"phf-{length}-{width}"
                for n,item in enumerate(images,1):
                    response=context.request.get(item["url"],headers={"Referer":url},timeout=60000)
                    if not response.ok: raise RuntimeError(f"image HTTP {response.status}: {item['url']}")
                    body=response.body(); ctype=response.headers.get("content-type","").lower()
                    if not ctype.startswith("image/") or len(body)<5000: raise RuntimeError("invalid image response")
                    sig=body[:16]
                    ext=".jpg" if sig.startswith(b"\\xff\\xd8\\xff") else ".png" if sig.startswith(b"\\x89PNG") else ".webp" if sig[8:12]==b"WEBP" else Path(urlparse(item["url"]).path).suffix.lower()
                    if ext not in (".jpg",".png",".webp"): raise RuntimeError("unsupported image format")
                    digest=hashlib.sha256(body).hexdigest()[:12]
                    filename=f"{slug}-{n:02d}-{digest}{ext}"
                    (out/filename).write_bytes(body)
                    rows.append({"model":f"ПХФ-{length}.{width}","product_url":url,"image_url":item["url"],
                                 "alt":item.get("alt",""),"width":item["width"],"height":item["height"],
                                 "saved_file":filename,"bytes":len(body)})
                time.sleep(1.0)
            except Exception as e:
                failures.append({"model":f"ПХФ-{length}.{width}","url":url,"error":str(e)})
                print("[ERROR]",url,str(e),flush=True)
        browser.close()
    with (out/"manifest.csv").open("w",newline="",encoding="utf-8-sig") as f:
        w=csv.DictWriter(f,fieldnames=["model","product_url","image_url","alt","width","height","saved_file","bytes"])
        w.writeheader();w.writerows(rows)
    (out/"errors.json").write_text(__import__("json").dumps(failures,ensure_ascii=False,indent=2),encoding="utf-8")
    (out/"SOURCE.txt").write_text("Источник: AWСтрой, товарные галереи ПХФ серии 1.450.3-7.94. При использовании каждого файла сохранять прямую ссылку на товарную карточку из manifest.csv.\\n",encoding="utf-8")
    print(f"COMPLETE products={len(products)} images={len(rows)} failures={len(failures)}",flush=True)
    if not rows or failures: raise SystemExit(1)

if __name__=="__main__": main()
