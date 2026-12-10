#!/usr/bin/env python3
"""Import the already downloaded AWStroy artifact; never contacts AWStroy."""
import argparse, csv, hashlib
from pathlib import Path
from PIL import Image

EXPECTED_MODELS = [f"КГ-{h}" for h in range(12,79,6)] + [f"КХ-{h}" for h in range(12,79,6)]

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--source",required=True)
    parser.add_argument("--output",required=True)
    args=parser.parse_args()
    source,output=Path(args.source),Path(args.output)
    with (source/"manifest.csv").open(newline="",encoding="utf-8-sig") as f:
        rows=list(csv.DictReader(f))
    models=sorted({r["model"] for r in rows})
    if models!=sorted(EXPECTED_MODELS):
        raise SystemExit(f"Expected 24 column models, got {len(models)}: {models}")
    product_rows=[r for r in rows if r.get("alt","").startswith("Колонна")]
    selected=[]
    for model in EXPECTED_MODELS:
        matches=[r for r in product_rows if r["model"]==model and r["source"]=="image-link" and r.get("alt","").startswith("Колонна") and int(r["width"])<int(r["height"])]
        if len(matches)!=1: raise SystemExit(f"{model}: expected one original drawing, got {len(matches)}")
        r=matches[0]; prefix="kg" if model.startswith("КГ-") else "kx"; h=model.split("-")[1]
        selected.append({"family":"КГ" if prefix=="kg" else "КХ","model":model,"product_url":r["product_url"],"image_url":r["image_url"],"saved_file":r["saved_file"],"output_file":f"chertezh-{prefix}-{h}.webp","sha256":r["sha256"],"width":r["width"],"height":r["height"]})
    if len(selected)!=24: raise SystemExit(f"Expected 24 drawings, got {len(selected)}")
    output.mkdir(parents=True,exist_ok=True)
    for item in selected:
        src=source/item["saved_file"]
        if not src.is_file(): raise SystemExit(f"Missing artifact image: {src}")
        with Image.open(src) as im: im.convert("RGB").save(output/item["output_file"],"WEBP",quality=90,method=6)
    (output/"SOURCE.txt").write_text("24 индивидуальных чертежа AWСтрой, серия 1.450.3-7.94.\nИсточник: GitHub Actions artifact awstroy-kolonny-source, run 47385096067.\nОбщая фотография хранится отдельно как пользовательский PNG с прозрачностью.\nПовторное обращение к AWСтрой не выполнялось.\n",encoding="utf-8")
    print("Imported exactly 24 original drawings from the existing artifact; no AWStroy download was performed.")

if __name__=="__main__": main()
