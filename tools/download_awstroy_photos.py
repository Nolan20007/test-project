#!/usr/bin/env python3
"""Browser-based photo collector for awstroy.ru, series 1.450.3-7.94.
Requires: pip install playwright; playwright install chromium
"""
from __future__ import annotations
import argparse, csv, hashlib, json, re, sys, time
from pathlib import Path
from urllib.parse import urljoin, urlparse, urldefrag
from urllib.robotparser import RobotFileParser
from playwright.sync_api import sync_playwright, TimeoutError as PlaywrightTimeoutError

CATEGORY_URL = "https://awstroy.ru/category/lestnitsy-stalnye/"
DOMAIN = "awstroy.ru"
SERIES = ("1.450.3-7.94", "1-450-3-7-94")
FAMILIES = ("LGF", "LGR", "LHF", "LHR", "LHV")  # Only groups currently missing photos
EXCLUDED_FAMILIES = ("LGV", "OSG", "USG", "SG")  # Already have photos; never collect these
FAMILY_RE = re.compile(r"(?<![A-Z])(" + "|".join(FAMILIES) + r")(?![A-Z])", re.I)
IMAGE_RE = re.compile(r"\.(?:jpe?g|png|webp|avif|gif)(?:$|[?#])", re.I)

def clean(url):
    return urldefrag(url)[0].rstrip("/")

def same_site(url):
    host=(urlparse(url).hostname or "").lower()
    return host == DOMAIN or host.endswith("." + DOMAIN)

def family_of(text):
    m=FAMILY_RE.search(text.upper())
    return m.group(1).upper() if m else None

def robots_allowed(context):
    response=context.request.get("https://awstroy.ru/robots.txt", timeout=30000)
    if not response.ok:
        raise RuntimeError(f"robots.txt returned HTTP {response.status}")
    parser=RobotFileParser()
    parser.parse(response.text().splitlines())
    ua="Mozilla/5.0 SeriesPhotoCollector/2.0"
    if not parser.can_fetch(ua, CATEGORY_URL):
        raise RuntimeError("robots.txt disallows category crawling")
    return True

def product_links(page, limit):
    queue=[CATEGORY_URL]; visited=set(); found={}
    while queue:
        url=clean(queue.pop(0))
        if url in visited: continue
        visited.add(url)
        print("[CATEGORY]",url,flush=True)
        page.goto(url,wait_until="domcontentloaded",timeout=90000)
        page.wait_for_timeout(1200)
        data=page.locator("body").evaluate("""body => {
          const links=[...body.querySelectorAll('a[href*="/product/"]')].map(a=>{
            const im=a.querySelector('img');
            return {url:a.href,text:[a.innerText,a.title,im?.alt].filter(Boolean).join(' ')};
          });
          const next=[...document.querySelectorAll('a.next.page-numbers[href],a[rel~="next"][href],.woocommerce-pagination a[href]')].map(a=>a.href);
          return {links,next};
        }""")
        for item in data["links"]:
            href=clean(item["url"])
            if not same_site(href): continue
            # Product slug often contains series; product page is checked again later.
            family=family_of(item["text"]+" "+href)
            if family and (any(s in item["text"] for s in SERIES) or any(s in href.lower() for s in SERIES) or "lestnica-" in href):
                found.setdefault(href,{"url":href,"label":item["text"],"family":family})
        for nxt in data["next"]:
            nxt=clean(nxt)
            if same_site(nxt) and "/category/" in nxt and nxt not in visited and nxt not in queue:
                queue.append(nxt)
        if limit and len(found)>=limit: break
        time.sleep(1)
    return list(found.values())[:limit] if limit else list(found.values())

def extract_images(page, product_url):
    # Product galleries on awstroy use a theme-specific markup, not always
    # WooCommerce's standard .woocommerce-product-gallery wrapper. Inspect
    # the product content, every image's lazy attributes, linked originals,
    # responsive sources, CSS backgrounds and browser-loaded image resources.
    page.evaluate("""async () => {
      const pause=ms=>new Promise(r=>setTimeout(r,ms));
      let last=0;
      for(let i=0;i<12;i++){
        window.scrollTo(0,document.body.scrollHeight);
        await pause(450);
        const h=document.body.scrollHeight;
        if(h===last) break;
        last=h;
      }
      window.scrollTo(0,0);
      await pause(500);
    }""")
    page.wait_for_timeout(500)
    candidates=page.evaluate("""() => {
      const out=[];
      const add=(url,source,alt='')=>{
        if(!url || typeof url!=='string') return;
        try {
          const u=new URL(url,location.href);
          if(!['http:','https:'].includes(u.protocol)) return;
          out.push({url:u.href,source,alt:alt||''});
        } catch {}
      };
      const roots=[...document.querySelectorAll('main,#primary,.site-main,.woocommerce,.product,.product-page,[class*="product"]')];
      const scope=[...new Set(roots.length?roots:[document.body])];
      for(const root of scope){
        for(const img of root.querySelectorAll('img')){
          const alt=img.alt||img.title||'';
          add(img.currentSrc,'img-current',alt);
          add(img.src,'img-src',alt);
          for(const attr of ['data-src','data-lazy-src','data-original','data-large_image','data-large-image','data-zoom-image','data-full','data-image']){
            add(img.getAttribute(attr),'img-'+attr,alt);
          }
          if(img.srcset) for(const entry of img.srcset.split(',')) add(entry.trim().split(/\s+/)[0],'img-srcset',alt);
          const picture=img.closest('picture');
          if(picture) for(const source of picture.querySelectorAll('source[srcset]')){
            for(const entry of source.srcset.split(',')) add(entry.trim().split(/\s+/)[0],'picture-srcset',alt);
          }
          const link=img.closest('a[href]');
          if(link) add(link.href,'image-link',alt);
        }
        for(const a of root.querySelectorAll('a[href]')){
          const href=a.href||'';
          if(/\.(?:jpe?g|png|webp|avif|gif)(?:$|[?#])/i.test(href)) add(href,'linked-image',a.innerText||a.title||'');
          for(const attr of ['data-large_image','data-full-image','data-zoom-image','data-image']){
            add(a.getAttribute(attr),'link-'+attr,a.innerText||a.title||'');
          }
        }
        for(const el of root.querySelectorAll('[style*="background"]')){
          const bg=getComputedStyle(el).backgroundImage;
          for(const match of bg.matchAll(/url\(["']?(.*?)["']?\)/g)) add(match[1],'css-background',el.getAttribute('aria-label')||'');
        }
      }
      for(const entry of performance.getEntriesByType('resource')){
        if(entry.initiatorType==='img') add(entry.name,'performance-img');
      }
      return out;
    }""")
    urls=[]
    seen=set()
    for item in candidates:
        u=item["url"]
        if not same_site(u) or not IMAGE_RE.search(urlparse(u).path): continue
        path=urlparse(u).path.lower()
        if any(x in path for x in ("logo","icon","banner","placeholder","/thumb/","/avatar/")): continue
        if re.search(r"-\d{2,4}x\d{2,4}(?=\.)",path): continue
        # Prefer images tied to the product itself; retain linked/full originals
        # even when the site's theme does not expose a conventional gallery.
        alt=item.get("alt","")
        if alt and not re.search(r"лестниц|ЛГФ|ЛГР|ЛХВ|ЛХФ|ЛХР",alt,re.I):
            if item["source"] not in ("performance-img", "linked-image", "image-link"): continue
        if u not in seen:
            seen.add(u); urls.append(item)
    verified=[]
    for item in urls:
        try:
            dims=page.evaluate("""url=>new Promise(resolve=>{
              const im=new Image(),t=setTimeout(()=>resolve({w:0,h:0}),12000);
              im.onload=()=>{clearTimeout(t);resolve({w:im.naturalWidth,h:im.naturalHeight})};
              im.onerror=()=>{clearTimeout(t);resolve({w:0,h:0})}; im.src=url;
            })""",item["url"])
            if dims["w"]>=500 and dims["h"]>=300:
                item.update(width=dims["w"],height=dims["h"]); verified.append(item)
        except Exception: pass
    return verified

def save_image(context, item, destination, referer):
    last=None
    for attempt in range(1,4):
        try:
            response=context.request.get(item["url"],headers={"Referer":referer},timeout=60000)
            if not response.ok: raise RuntimeError(f"HTTP {response.status}")
            body=response.body(); ctype=response.headers.get("content-type","").lower()
            if not ctype.startswith("image/"): raise RuntimeError("not image: "+ctype)
            if len(body)<5000: raise RuntimeError(f"too small: {len(body)} bytes")
            sig=body[:16]
            ext=(".jpg" if sig.startswith(b"\xff\xd8\xff") else ".png" if sig.startswith(b"\x89PNG") else
                 ".webp" if sig[8:12]==b"WEBP" else ".gif" if sig.startswith((b"GIF87a",b"GIF89a")) else
                 ".avif" if b"ftypavif" in body[:32] else Path(urlparse(item["url"]).path).suffix.lower())
            if ext not in (".jpg",".jpeg",".png",".webp",".gif",".avif"): raise RuntimeError("unknown image format")
            digest=hashlib.sha256(body).hexdigest()[:12]
            path=destination.with_name(destination.stem+"-"+digest+ext)
            path.parent.mkdir(parents=True,exist_ok=True)
            if not path.exists(): path.write_bytes(body)
            return str(path),len(body),"saved"
        except Exception as e:
            last=e; time.sleep(attempt)
    raise RuntimeError(str(last))

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--output",default="awstroy-photos")
    ap.add_argument("--limit",type=int,default=0,help="test only first N products")
    ap.add_argument("--delay",type=float,default=1.0)
    args=ap.parse_args()
    out=Path(args.output); out.mkdir(parents=True,exist_ok=True)
    rows=[]; total=0; failed=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True)
        context=browser.new_context(viewport={"width":1440,"height":1000},user_agent="Mozilla/5.0 SeriesPhotoCollector/2.0")
        page=context.new_page(); page.set_default_timeout(15000)
        robots_allowed(context)
        products=product_links(page,args.limit)
        print(f"Discovered product pages: {len(products)}",flush=True)
        for i,product in enumerate(products,1):
            try:
                page.goto(product["url"],wait_until="domcontentloaded",timeout=90000)
                page.wait_for_timeout(1400)
                title=page.locator("h1.product_title,h1").first.inner_text(timeout=5000)
                body_text=page.locator("body").inner_text(timeout=5000)
                family=family_of(title+" "+product["url"]+" "+body_text[:4000]) or product["family"]
                if family in EXCLUDED_FAMILIES or family not in FAMILIES:
                    print("[SKIP excluded family]",family,title,flush=True); continue
                if not any(s in body_text for s in SERIES) and not any(s in product["url"].lower() for s in SERIES):
                    print("[SKIP non-series]",title,flush=True); continue
                images=extract_images(page,product["url"])
                print(f"[{i}/{len(products)}] {family} | {title} | originals: {len(images)}",flush=True)
                slug=re.sub(r"[^a-zA-Z0-9_-]+","-",urlparse(product["url"]).path.strip("/").split("/")[-1])[:90]
                for n,item in enumerate(images,1):
                    try:
                        saved,size,status=save_image(context,item,out/family/f"{slug}-{n:02d}",product["url"])
                        total+=1
                    except Exception as e:
                        saved="";size=0;status="ERROR: "+str(e)
                        failed.append({"product":product["url"],"image":item["url"],"error":str(e)})
                    rows.append({"family":family,"product":title,"product_url":product["url"],"image_url":item["url"],
                                 "width":item["width"],"height":item["height"],"bytes":size,"saved_file":saved,"status":status})
                time.sleep(max(args.delay,0.5))
            except Exception as e:
                failed.append({"product":product["url"],"error":str(e)})
                print("[PRODUCT ERROR]",product["url"],str(e),flush=True)
        browser.close()
    with (out/"manifest.csv").open("w",newline="",encoding="utf-8-sig") as f:
        w=csv.DictWriter(f,fieldnames=["family","product","product_url","image_url","width","height","bytes","saved_file","status"])
        w.writeheader();w.writerows(rows)
    (out/"SOURCE.txt").write_text("Источник: АЛЬФАВОДОСТРОЙ https://awstroy.ru/category/lestnitsy-stalnye/\nФотографии товарных страниц серии 1.450.3-7.94. При использовании указывать ссылку на соответствующую страницу товара awstroy.ru.\n",encoding="utf-8")
    (out/"errors.json").write_text(json.dumps(failed,ensure_ascii=False,indent=2),encoding="utf-8")
    print(f"COMPLETE products={len(products)} images={len(rows)} downloaded={total} errors={len(failed)} output={out}",flush=True)
    return 0
if __name__=="__main__":
    try: raise SystemExit(main())
    except KeyboardInterrupt: raise SystemExit(130)
