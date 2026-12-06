#!/usr/bin/env python3
"""Download only the shared railing photo and angle/family drawings from four representative AWStroy cards."""
import csv, hashlib, re, time
from urllib.robotparser import RobotFileParser
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

CATEGORY = "https://awstroy.ru/category/ograzhdeniya-dlya-lestnits/"
MARKERS = ("1.450.3-7.94", "1-450-3-7-94")
TARGETS = {("ОЛГ","45"),("ОЛГ","60"),("ОЛХ","45"),("ОЛХ","60")}
IMG = re.compile(r"\.(?:jpe?g|png|webp|avif|gif)(?:$|[?#])", re.I)

def main():
    out = Path("awstroy-railings-five-assets")
    out.mkdir(exist_ok=True)
    rows, errors, hashes = [], [], {}
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width":1440,"height":1000})
        page = context.new_page()
        response = context.request.get("https://awstroy.ru/robots.txt", timeout=30000)
        if not response.ok:
            raise RuntimeError(f"Cannot verify robots.txt: HTTP {response.status}")
        robots = RobotFileParser()
        robots.parse(response.text().splitlines())
        if not robots.can_fetch("Mozilla/5.0 SeriesRailingsAssetCollector/1.0", CATEGORY):
            raise RuntimeError("robots.txt disallows crawling the railing category")
        page.goto(CATEGORY, wait_until="domcontentloaded", timeout=90000)
        try:
            button = page.get_by_text("Показать все", exact=False).first
            if button.is_visible(timeout=1500):
                button.click(timeout=5000)
                page.wait_for_timeout(1500)
        except Exception:
            pass
        products = page.locator('a[href*="/product/"]').evaluate_all("""els => els.map(a=>({url:a.href,text:(a.innerText||'')+' '+(a.querySelector('img')?.alt||'')}))""")
        chosen = {}
        for item in products:
            text = item["text"] + " " + item["url"]
            family = next((f for f in ("ОЛГ","ОЛХ") if f in text.upper()), None)
            angle_match = re.search(r"\b(45|60)\b", text)
            angle = angle_match.group(1) if angle_match else None
            if family and angle and (family,angle) in TARGETS and any(x in text for x in MARKERS):
                chosen.setdefault((family,angle), item["url"])
        if set(chosen) != TARGETS:
            raise RuntimeError(f"Could not locate one representative product for each family/angle: {chosen}")
        for (family,angle), url in sorted(chosen.items()):
            page.goto(url, wait_until="domcontentloaded", timeout=90000)
            page.wait_for_timeout(1200)
            title = page.locator("h1").first.inner_text(timeout=7000)
            page.evaluate("""async()=>{for(let i=0;i<8;i++){window.scrollTo(0,document.body.scrollHeight);await new Promise(r=>setTimeout(r,250));}window.scrollTo(0,0)}""")
            found = page.evaluate("""() => {
              const root=document.querySelector('.woocommerce-product-gallery')||document.querySelector('main')||document.body;
              const out=[];
              for(const im of root.querySelectorAll('img')){
                const vals=[im.currentSrc,im.src,im.getAttribute('data-large_image'),im.getAttribute('data-large-image'),im.getAttribute('data-src')];
                const a=im.closest('a[href]'); if(a) vals.push(a.href);
                for(const v of vals) if(v && /^https?:/i.test(v)) out.push(v);
              }
              return [...new Set(out)];
            }""")
            for url_img in found:
                if not IMG.search(urlparse(url_img).path):
                    continue
                try:
                    r = context.request.get(url_img, headers={"Referer":url}, timeout=45000)
                    if not r.ok or not r.headers.get("content-type","").lower().startswith("image/"):
                        continue
                    body = r.body()
                    if len(body)<3000: continue
                    digest=hashlib.sha256(body).hexdigest()
                    if digest in hashes: continue
                    ext=Path(urlparse(url_img).path).suffix.lower()
                    if ext not in (".jpg",".jpeg",".png",".webp",".gif",".avif"): ext=".img"
                    name=f"asset-{len(hashes)+1:02d}{ext}"
                    (out/name).write_bytes(body)
                    hashes[digest]=name
                    rows.append({"file":name,"family":family,"angle":angle,"product":title,"source_url":url_img,"sha256":digest,"bytes":len(body)})
                except Exception as e:
                    errors.append({"url":url_img,"error":str(e)})
            print(f"{family} {angle}: просмотрена одна карточка; найдено уникальных изображений всего {len(hashes)}",flush=True)
            time.sleep(0.5)
        browser.close()
    with (out/"manifest.csv").open("w",newline="",encoding="utf-8-sig") as f:
        w=csv.DictWriter(f,fieldnames=["file","family","angle","product","source_url","sha256","bytes"]);w.writeheader();w.writerows(rows)
    (out/"errors.txt").write_text("\n".join(str(e) for e in errors),encoding="utf-8")
    print(f"UNIQUE_IMAGE_FILES={len(rows)}",flush=True)
    print(f"FILES={[(r['file'],r['family'],r['angle'],r['bytes']) for r in rows]}",flush=True)
    if len(rows)>12:
        raise RuntimeError("Unexpectedly many unique images; inspect before packaging")
if __name__=="__main__":
    main()
