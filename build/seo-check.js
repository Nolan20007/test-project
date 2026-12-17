const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { registry: productUrlRegistry, getProductPathById, getAllProductPaths } = require('./product-url-registry');

const root = path.resolve(__dirname, '..');
const SITE_URL = 'https://stremyanki-dlya-kolodcev.ru';
const PRODUCT_CSV_FILES = [
  'data/ss1-products.csv',
  'data/ss2-products.csv',
  'data/nts-62-91-111b-products.csv',
  'data/nts-62-91-111-products.csv',
  'data/nts-62-91-111a-products.csv',
  'data/nts-62-91-112-products.csv',
  'data/nts-62-91-112a-products.csv',
  'data/nts-62-91-113-products.csv',
  'data/nts-62-91-114-products.csv',
  'data/ssg1-products.csv',
  'data/sx-products-seriya-1-450-3-7-94.csv',
  'data/osg-products.csv',
  'data/oskh-products.csv',
  'data/opbg-products.csv',
  'data/optg-products.csv',
  'data/opbh-products.csv',
  'data/opth-products.csv',
  'data/olg45-products.csv',
  'data/olg60-products.csv',
  'data/olh45-products.csv',
  'data/olh60-products.csv',
  'data/skoby-dlya-kolodcev-products.csv',
  'data/soedinitelnye-elementy-products.csv',
  'data/lestnica-podvesnaya-l-16.csv',
  'data/lestnica-ts-50-products.csv',
  'data/lestnica-ts-63-products.csv',
  'data/vdl-products-22.csv',
  'data/vdl-products-25.csv',
  'data/vdl-products-28.csv',
  'data/kl1-products.csv',
  'data/kl1-products-28.csv',
  'data/tmp-902-kruglye.csv',
  'data/tmp-902-perepadnye.csv',
  'data/tmp-902-pryamougolnye.csv',
  'data/l-19-products.csv',
  'data/l-1-l-2-sk-2201-88-35-products.csv',
  'data/lgv-products.csv',
  'data/lgf-products-seriya-1-450-3-7-94.csv',
  'data/lgr-products-seriya-1-450-3-7-94.csv',
  'data/lxf-products-seriya-1-450-3-7-94.csv',
  'data/lxv-products-seriya-1-450-3-7-94.csv',
  'data/lxr-products-seriya-1-450-3-7-94.csv',
  'data/phf-products-seriya-1-450-3-7-94.csv',
  'data/phv-products-seriya-1-450-3-7-94.csv',
  'data/phr-products-seriya-1-450-3-7-94.csv',
  'data/pgf-products-seriya-1-450-3-7-94.csv',
  'data/pgv-products-seriya-1-450-3-7-94.csv',
  'data/pgr-products-seriya-1-450-3-7-94.csv',
  'data/kolonny-kg-products-seriya-1-450-3-7-94.csv',
  'data/kolonny-kx-products-seriya-1-450-3-7-94.csv',
  'data/svyazi-svg-products-seriya-1-450-3-7-94.csv',
  'data/perehodnye-ploshchadki-p1-products.csv',
  'data/perehodnye-ploshchadki-p2-products.csv',
  'data/dobornye-elementy-products.csv',
  'data/stoiki-products-seriya-1-450-3-7-94.csv'
];

function parseCsvLine(line) {
  const cells = [];
  let value = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        value += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === ',' && !quoted) {
      cells.push(value);
      value = '';
    } else {
      value += char;
    }
  }
  cells.push(value);
  return cells;
}

function readCsv(file) {
  const content = fs.readFileSync(path.join(root, file), 'utf8').replace(/^\uFEFF/, '').trim();
  const lines = content.split(/\r?\n/);
  const headers = parseCsvLine(lines.shift());
  return lines.filter(Boolean).map(line => {
    const values = parseCsvLine(line);
    return Object.fromEntries(headers.map((header, index) => [header, values[index] ?? '']));
  });
}

function walkHtml(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) return walkHtml(absolute);
    return entry.isFile() && entry.name.endsWith('.html') ? [absolute] : [];
  });
}

function jsonLdObjects(html, file) {
  const scripts = [...html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  return scripts.map(match => {
    try {
      return JSON.parse(match[1]);
    } catch (error) {
      throw new Error(file + ': invalid JSON-LD: ' + error.message);
    }
  });
}

function assertRobotsPolicy() {
  const robots = fs.readFileSync(path.join(root, 'robots.txt'), 'utf8');
  const googleGroup = robots.split(/\n(?=User-agent:)/i).find(group => /^User-agent:\s*Google-Extended/im.test(group));
  assert(googleGroup, 'robots.txt: Google-Extended group is missing');
  assert(/Allow:\s*\//i.test(googleGroup), 'robots.txt: Google-Extended must be allowed');
  for (const blocked of ['/cart.html', '/data/', '/admin/', '/private/']) {
    assert(googleGroup.includes('Disallow: ' + blocked), 'robots.txt: Google-Extended must disallow ' + blocked);
  }
  assert(/User-agent:\s*OAI-SearchBot\s*\nAllow:\s*\//i.test(robots), 'robots.txt: OAI-SearchBot must be allowed');
  assert(/User-agent:\s*GPTBot\s*\nDisallow:\s*\//i.test(robots), 'robots.txt: GPTBot must remain blocked');
}

function assertSitemap() {
  const xml = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
  const urls = [...xml.matchAll(/<loc>([\s\S]*?)<\/loc>/g)].map(match => match[1].trim());
  assert(urls.length > 0, 'sitemap.xml contains no URLs');
  const combinedCatalogs = [
    { code: 'OLG', name: 'ОЛГ', csv45: 'data/olg45-products.csv', csv60: 'data/olg60-products.csv', page: 'series/1-450-3-7-94/ograzhdeniya-olg.html', legacy: ['series/1-450-3-7-94/ograzhdeniya-olg45.html', 'series/1-450-3-7-94/ograzhdeniya-olg60.html'] },
    { code: 'OLH', name: 'ОЛХ', csv45: 'data/olh45-products.csv', csv60: 'data/olh60-products.csv', page: 'series/1-450-3-7-94/ograzhdeniya-olh.html', legacy: ['series/1-450-3-7-94/ograzhdeniya-olh45.html', 'series/1-450-3-7-94/ograzhdeniya-olh60.html'] }
  ];
  for (const catalog of combinedCatalogs) {
    const rows45 = readCsv(catalog.csv45);
    const rows60 = readCsv(catalog.csv60);
    assert.strictEqual(rows45.length, 12, catalog.name + ' 45° catalog must contain 12 executions');
    assert.strictEqual(rows60.length, 12, catalog.name + ' 60° catalog must contain 12 executions');
    assert(rows45.every(row => row.id.startsWith(catalog.code + '45-') && Number(row.angle) === 45 && Number(row.weight) > 0 && Number(row.price) > 0), catalog.name + ' 45° rows must have correct IDs, angle, mass and final price');
    assert(rows60.every(row => row.id.startsWith(catalog.code + '60-') && Number(row.angle) === 60 && Number(row.weight) > 0 && Number(row.price) > 0), catalog.name + ' 60° rows must have correct IDs, angle, mass and final price');
    assert(urls.includes(SITE_URL + '/' + catalog.page), 'sitemap.xml must include combined ' + catalog.name + ' catalog');
    const catalogHtml = fs.readFileSync(path.join(root, catalog.page), 'utf8');
    assert(catalogHtml.includes('data-angle-filter="45"') && catalogHtml.includes('data-angle-filter="60"'), catalog.name + ' catalog must provide both angle filters');
    assert(catalogHtml.includes('applyAngle(null)'), catalog.name + ' catalog must show all angles by default');
    assert(!catalogHtml.includes('product-thumb-placeholder-image') && catalogHtml.includes('<th>Изображение</th>'), catalog.name + ' catalog must show real image thumbnails without placeholders');
    for (const row of [...rows45, ...rows60]) {
      const imagePath = String(row.image || '').replace(/^\/+/, '');
      assert(imagePath && fs.existsSync(path.join(root, imagePath)), catalog.name + ' thumbnail file must exist for ' + row.id);
      assert(catalogHtml.includes('src="/' + imagePath + '"'), catalog.name + ' table must render the local thumbnail for ' + row.id);
    }
    const allRows = [...rows45, ...rows60];
    assert.strictEqual(allRows.length, 24, catalog.name + ' combined catalog must contain 24 executions');
    for (const row of allRows) {
      assert(catalogHtml.includes('id="item-' + row.id + '"'), catalog.name + ' table is missing row ' + row.id);
      assert(catalogHtml.includes('data-item-id="' + row.id + '"'), catalog.name + ' cart ID differs from CSV for ' + row.id);
      assert(catalogHtml.includes('data-price="' + Number(row.price) + '"'), catalog.name + ' displayed cart price differs from CSV for ' + row.id);
      assert(catalogHtml.includes('data-item-weight="' + Number(row.weight) + '"'), catalog.name + ' cart weight differs from CSV for ' + row.id);
    }
    for (const legacyPath of catalog.legacy) {
      assert(!urls.includes(SITE_URL + '/' + legacyPath), 'legacy angle URL must not remain in sitemap: ' + legacyPath);
      const legacyHtml = fs.readFileSync(path.join(root, legacyPath), 'utf8');
      assert(/http-equiv=["']refresh["']/i.test(legacyHtml), 'legacy angle URL must redirect: ' + legacyPath);
      assert(/<meta\b[^>]*name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(legacyHtml), 'legacy angle redirect must be noindex: ' + legacyPath);
      assert(legacyHtml.includes(SITE_URL + '/' + catalog.page), 'legacy angle redirect canonical must point to combined catalog: ' + legacyPath);
    }
  }
  assert.strictEqual(new Set(urls).size, urls.length, 'sitemap.xml contains duplicate URLs');

  const sitemapProductPaths = urls.filter(url => new URL(url).pathname.startsWith('/products/'))
    .map(url => decodeURIComponent(new URL(url).pathname)).sort();
  const registryProductPaths = getAllProductPaths();
  const indexableRegistryProductPaths = registryProductPaths.filter(productPath => {
    const productFile = path.resolve(root, productPath.slice(1));
    if (!fs.existsSync(productFile)) return true;
    const html = fs.readFileSync(productFile, 'utf8');
    return !/<meta\b[^>]*name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(html);
  }).sort();
  assert.strictEqual(registryProductPaths.length, new Set(registryProductPaths).size, 'product URL registry contains duplicate paths');
  assert.deepStrictEqual(indexableRegistryProductPaths, sitemapProductPaths, 'indexable product URL registry entries must exactly match product URLs in sitemap.xml');
  for (const [legacyPath, targetPath] of Object.entries(productUrlRegistry.legacyAliases || {})) {
    const legacyFile = path.resolve(root, legacyPath.slice(1));
    const targetFile = path.resolve(root, targetPath.slice(1));
    assert(fs.existsSync(legacyFile), 'legacy alias source page is missing: ' + legacyPath);
    assert(fs.existsSync(targetFile), 'legacy alias target page is missing: ' + targetPath);
    assert(registryProductPaths.includes(targetPath), 'legacy alias target is not registered: ' + targetPath);
    const legacyHtml = fs.readFileSync(legacyFile, 'utf8');
    const canonical = legacyHtml.match(/<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["']/i);
    assert(canonical && canonical[1] === SITE_URL + targetPath, 'legacy alias canonical mismatch: ' + legacyPath);
    assert(/<meta\b[^>]*name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(legacyHtml), 'legacy alias must remain noindex: ' + legacyPath);
  }

  for (const url of urls) {
    assert(!url.endsWith('/cart.html') && !url.endsWith('/404.html'), 'sitemap.xml contains excluded URL: ' + url);
    const pathname = new URL(url).pathname;
    const relative = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1));
    const absolute = path.resolve(root, relative);
    assert(absolute.startsWith(root + path.sep), 'sitemap URL escapes repository root: ' + url);
    assert(fs.existsSync(absolute), 'sitemap URL has no generated file: ' + url);
    const html = fs.readFileSync(absolute, 'utf8');
    assert(!/<meta\b[^>]*name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(html), 'noindex page is listed in sitemap: ' + url);
    const canonical = html.match(/<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["']/i);
    assert(canonical, 'missing canonical: ' + url);
    assert.strictEqual(canonical[1], url, 'canonical mismatch: ' + url);
    jsonLdObjects(html, relative);
  }
  return urls.length;
}

function assertCsvProducts() {
  const productFiles = walkHtml(path.join(root, 'products'));
  const productsBySku = new Map();

  for (const file of productFiles) {
    const html = fs.readFileSync(file, 'utf8');
    const normalizedFile = file.split(path.sep).join('/');
    const isSvgTiePage = normalizedFile.includes('/products/svyazi-seriya-1-450-3-7-94/');
    const isStandPage = normalizedFile.includes('/products/stoiki-seriya-1-450-3-7-94/');
    if (/<meta\b[^>]*name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(html) && !isSvgTiePage && !isStandPage) continue;
    for (const object of jsonLdObjects(html, path.relative(root, file))) {
      if (object && object['@type'] === 'Product' && object.sku) {
        assert(!productsBySku.has(String(object.sku)), 'duplicate Product JSON-LD sku: ' + object.sku);
        productsBySku.set(String(object.sku), { object, html, file });
      }
    }
  }

  let expectedProducts = 0;
  for (const csvFile of PRODUCT_CSV_FILES) {
    for (const row of readCsv(csvFile)) {
      expectedProducts += 1;
      const entry = productsBySku.get(String(row.id));
      assert(entry, csvFile + ': no generated Product page for CSV id ' + row.id);
      const object = entry.object;
      const html = entry.html;
      const isSeries1450Ladder = /^data\/l(?:gf|gr|xf|xv|xr)-products-seriya-1-450-3-7-94\.csv$/.test(csvFile);
      const isKolonny = /^data\/kolonny-(?:kg|kx)-products-seriya-1-450-3-7-94\.csv$/.test(csvFile);
      const isSvgTie = csvFile === 'data/svyazi-svg-products-seriya-1-450-3-7-94.csv';
      const isStand = csvFile === 'data/stoiki-products-seriya-1-450-3-7-94.csv';
      const isTransitionPlatform = csvFile === 'data/perehodnye-ploshchadki-p1-products.csv' || csvFile === 'data/perehodnye-ploshchadki-p2-products.csv';
      const isDobor = csvFile === 'data/dobornye-elementy-products.csv';
      const isNtsPlatform = /^data\/nts-62-91-112a?-products\.csv$/.test(csvFile) || csvFile === 'data/nts-62-91-113-products.csv' || csvFile === 'data/nts-62-91-114-products.csv';
      const lengthCm = isStand ? Number(row.height) / 10 : isDobor ? (String(row.length || '').trim() ? Number(row.length) / 10 : 0) : isTransitionPlatform ? Number(row.length) : isSvgTie ? Number(row.validation_dimension_cm) : (isSeries1450Ladder || isKolonny) ? Number(row.height) / 10 : Number(row.length);
      const widthMm = Number(row.width) * 10;
      const weight = Number(row.weight).toFixed(2).replace('.', ',');
      if (!isDobor && !isNtsPlatform) assert(Number.isFinite(lengthCm) && lengthCm > 0, csvFile + '/' + row.id + ': invalid CSV length/height');
      if (!isKolonny && !isDobor && !isStand && !isNtsPlatform) assert(Number.isFinite(widthMm) && widthMm > 0, csvFile + '/' + row.id + ': invalid CSV width');
      if (!isNtsPlatform) assert(Number.isFinite(Number(row.weight)) && Number(row.weight) > 0, csvFile + '/' + row.id + ': invalid CSV weight');
      const isConnector = csvFile === 'data/soedinitelnye-elementy-products.csv';
      const isSkoby = csvFile === 'data/skoby-dlya-kolodcev-products.csv';
      const isLgv = csvFile === 'data/lgv-products.csv';
      const isOPTG = csvFile === 'data/optg-products.csv';
      const isOLH45 = csvFile === 'data/olh45-products.csv' || csvFile === 'data/olh60-products.csv';
      const isOPBH = csvFile === 'data/opbh-products.csv';
      const isOPTH = csvFile === 'data/opth-products.csv';
      const firstLabel = String(row.dimension1_label || (isConnector ? 'Ширина' : isLgv ? 'Высота изделия' : 'Длина'));
      const secondLabel = String(row.dimension2_label || (isConnector ? 'Высота' : 'Ширина'));
      const isL1L2 = csvFile === 'data/l-1-l-2-sk-2201-88-35-products.csv';
      const firstDimensionMatches = isDobor ? true : isStand
        ? object.description.includes('Высота Hс ' + Number(row.height) + ' мм')
        : isKolonny || isSvgTie
        ? object.description.includes('Ширина B ' + widthMm + ' мм')
        : isTransitionPlatform
          ? object.description.includes('Ширина B ' + widthMm + ' мм') &&
            object.description.includes('высота H ' + Number(row.height) + ' мм') &&
            object.description.includes('длина ' + Number(row.length_mm) + ' мм')
          : false;
      const firstDimensionMatchesLegacy = isDobor ? true : isStand
        ? object.description.includes('Высота Hс ' + Number(row.height) + ' мм')
        : isTransitionPlatform
        ? object.description.includes('Ширина B ' + widthMm + ' мм') && object.description.includes('высота H ' + Number(row.height) + ' мм') && object.description.includes('длина ' + Number(row.length_mm) + ' мм')
        : isKolonny
        ? object.description.includes('Высота H ' + Number(row.height) + ' мм')
        : isLgv
        ? object.description.includes('высота ' + Number(row.height) + ' мм') &&
          object.description.includes('длина ступени ' + lengthCm + ' см') &&
          object.description.includes('Угол наклона ' + Number(row.angle) + '°')
        : (isOPTG || isOPTH)
          ? object.description.includes('Ширина B ' + Math.round(lengthCm * 10) + ' мм')
        : isOPBH
          ? object.description.includes('Длина L ' + Math.round(lengthCm * 10) + ' мм')
        : isSeries1450Ladder
          ? object.description.includes('высота ' + Number(row.height) + ' мм') &&
            object.description.includes('Угол наклона ' + Number(row.angle) + '°')
        : isL1L2
          ? object.description.includes('Габариты ' + Math.round(lengthCm * 10) + ' × ' + widthMm + ' мм')
          : (isConnector || isSkoby)
            ? object.description.includes(firstLabel + ' ' + lengthCm + ' см')
            : object.description.includes('Длина ' + lengthCm + ' см') || object.description.includes('Высота ' + lengthCm + ' см');
      if (!isNtsPlatform) assert(isSvgTie ? firstDimensionMatches : (firstDimensionMatchesLegacy || firstDimensionMatches), csvFile + '/' + row.id + ': first dimension label/value differs from CSV');
      if (isL1L2) {
        assert(object.description.includes('Габариты ' + Math.round(lengthCm * 10) + ' × ' + widthMm + ' мм'), csvFile + '/' + row.id + ': combined dimensions differ from CSV');
      } else if (isOPTG || isOPTH) {
        assert(object.description.includes('высота H ' + widthMm + ' мм'), csvFile + '/' + row.id + ': OPTG height label/value differs from CSV');
      } else if (isOPBH) {
        assert(object.description.includes('высота H ' + widthMm + ' мм'), csvFile + '/' + row.id + ': OPBH height label/value differs from CSV');
      } else if (isOLH45) {
        assert(object.description.includes(Number(row.height_mm) + ' мм'), csvFile + '/' + row.id + ': JSON-LD height differs from CSV');
        assert(html.includes('<td>Высота ограждения</td><td>' + row.height_mm + ' мм</td>'), csvFile + '/' + row.id + ': visible railing height differs from CSV');
        assert(/class=["\']mp-gallery["\']/.test(html) && /id=["\']lightbox["\']/.test(html) && /id=["\']mainImage["\']/.test(html) && Boolean(object.image), csvFile + '/' + row.id + ': supplied technical drawings must appear in the product gallery and Product JSON-LD image');
      } else if (isSvgTie) {
        const expectedTieHeight = String(row.height || '').trim() ? Number(row.height) + ' мм' : '—';
        assert(html.includes('<td>Высота H</td><td>' + expectedTieHeight + '</td>'), csvFile + '/' + row.id + ': visible tie height differs from CSV');
        assert(html.includes('<td>Ширина B</td><td>' + widthMm + ' мм</td>'), csvFile + '/' + row.id + ': visible tie width differs from CSV');
      } else if (!isKolonny && !isTransitionPlatform && !isDobor && !isStand && !isNtsPlatform) {
        assert(object.description.includes(secondLabel.toLowerCase() + ' ' + widthMm + ' мм'), csvFile + '/' + row.id + ': second dimension label/value differs from CSV');
      }
      if (isSkoby || isConnector) {
        assert(html.includes('<td>' + firstLabel + '</td><td>' + row.length + ' см</td>'), csvFile + '/' + row.id + ': visible first dimension differs from CSV');
        assert(html.includes('<td>' + secondLabel + '</td><td>' + row.width + ' см</td>'), csvFile + '/' + row.id + ': visible second dimension differs from CSV');
      }
      if (isTransitionPlatform) {
        assert(html.includes('<td>Ширина B</td><td>' + widthMm + ' мм</td>'), csvFile + '/' + row.id + ': visible transition platform width differs from CSV');
        assert(html.includes('<td>Высота H</td><td>' + Number(row.height) + ' мм</td>'), csvFile + '/' + row.id + ': visible transition platform height differs from CSV');
        assert(html.includes('<td>Длина</td><td>' + Number(row.length_mm) + ' мм</td>'), csvFile + '/' + row.id + ': visible transition platform length differs from CSV');
        assert(html.includes(row.material), csvFile + '/' + row.id + ': transition platform profile type missing');
      }
      if (isKolonny) {
        assert(html.includes('<td>Высота H</td><td>' + row.height + ' мм</td>'), csvFile + '/' + row.id + ': visible column height differs from CSV');
        assert(html.includes('<td>Масса</td><td>' + Number(row.weight).toFixed(2).replace('.', ',') + ' кг</td>'), csvFile + '/' + row.id + ': visible column weight differs from CSV');
        const expectedCartCall = ',' + Number(row.price) + ',' + (Number(row.height) / 10) + ',' + Number(row.weight) + ')';
        assert(html.includes(expectedCartCall), csvFile + '/' + row.id + ': cart must receive column height in centimetres');
      }
      if (isStand) {
        const visibleWeight = Number(row.weight).toFixed(2).replace('.', ',');
        assert(html.includes('<td>Высота Hс</td><td>' + Number(row.height) + ' мм</td>'), csvFile + '/' + row.id + ': stand height differs from source');
        assert(html.includes('<td>Исполнение</td><td>' + row.description + '</td>'), csvFile + '/' + row.id + ': stand execution/variant differs from CSV');
        assert(html.includes('<td>Масса</td><td>' + visibleWeight + ' кг</td>'), csvFile + '/' + row.id + ': stand mass differs from CSV');
        assert(html.includes('data-price="' + Number(row.price) + '"'), csvFile + '/' + row.id + ': final stand price missing from cart controls');
        assert(html.includes('Добавить в корзину'), csvFile + '/' + row.id + ': standard cart control missing');
        assert(!html.includes('Цена по запросу'), csvFile + '/' + row.id + ': priced stand must not be quote-only');
        assert(/class=["']mp-gallery["']/.test(html) && Boolean(object.image), csvFile + '/' + row.id + ': approved stand view and drawing must appear in the product gallery and Product JSON-LD image');
        const standGalleryMatch = html.match(/<script type="application\/json" id="product-gallery-data">([\s\S]*?)<\/script>/);
        assert(standGalleryMatch, csvFile + '/' + row.id + ': stand product gallery JSON is missing');
        const standGallery = JSON.parse(standGalleryMatch[1]);
        const expectedStandImages = String(row.images || '').split(';').filter(Boolean);
        assert.strictEqual(standGallery.length, expectedStandImages.length, csvFile + '/' + row.id + ': stand gallery item count differs from CSV');
        expectedStandImages.forEach((imagePath, index) => assert.strictEqual(standGallery[index].src, '../../' + imagePath, csvFile + '/' + row.id + ': stand gallery image differs from CSV at position ' + index));
        assert(/name=["']robots["'][^>]*content=["']index, follow["']/.test(html), csvFile + '/' + row.id + ': stand page must be indexable');
      }
      if (isDobor) {
        assert(html.includes(row.description), csvFile + '/' + row.id + ': confirmed description/dimensions missing from product page');
        assert(html.includes('<td>Масса</td><td>' + weight + ' кг</td>'), csvFile + '/' + row.id + ': visible mass differs from CSV');
        assert(html.includes('data-price="' + Number(row.price) + '"'), csvFile + '/' + row.id + ': final price missing from cart controls');
        assert(html.includes('Добавить в корзину'), csvFile + '/' + row.id + ': standard cart control missing');
        assert(!html.includes('Цена по запросу'), csvFile + '/' + row.id + ': priced dobor element must not be quote-only');
        assert(!/class=["']mp-gallery["']/.test(html) && !object.image, csvFile + '/' + row.id + ': image/gallery must remain absent until supplied');
      }
      if (isLgv) {
        assert(html.includes('<td>Высота изделия</td><td>' + row.height + ' мм (' + (Number(row.height) / 10) + ' см)</td>'), csvFile + '/' + row.id + ': visible product height differs from CSV');
        assert(html.includes('<td>Длина ступени</td><td>' + row.length + ' см</td>'), csvFile + '/' + row.id + ': visible step length differs from CSV');
        assert(html.includes('<td>Угол наклона</td><td>' + row.angle + '°</td>'), csvFile + '/' + row.id + ': visible angle differs from CSV');
        const expectedCartLengthCm = Number(row.height) / 10;
        const expectedCartCall = ',' + Number(row.price) + ',' + expectedCartLengthCm + ',' + Number(row.weight) + ')';
        assert(html.includes(expectedCartCall), csvFile + '/' + row.id + ': cart must receive product height in centimetres');
        assert(html.includes('Добавить в корзину'), csvFile + '/' + row.id + ': expected standard product-page cart button');
      }
      const isNtsPlatform = /^data\/nts-62-91-(112|112a|113|114)-products\.csv$/.test(csvFile);
      if (!isNtsPlatform) assert(object.description.includes('масса ' + weight + ' кг'), csvFile + '/' + row.id + ': JSON-LD weight differs from CSV');

      const price = String(row.price || '').trim();
      const expectedPrice = price ? Number(price) : 0;
      if (expectedPrice > 0) {
        assert(object.offers, csvFile + '/' + row.id + ': priced product has no Product JSON-LD Offer');
        assert.strictEqual(String(object.offers.price), String(expectedPrice), csvFile + '/' + row.id + ': Offer price differs from CSV/calculated series price');
      } else {
        assert(!object.offers, csvFile + '/' + row.id + ': unpriced product has an unexpected Product JSON-LD Offer');
      }
      assert(html.includes('Артикул: ' + row.id) || html.includes('<strong>' + row.id + '</strong>') || html.includes('sku": "' + row.id), csvFile + '/' + row.id + ': product ID is not visible or structured');
      productsBySku.delete(String(row.id));
    }
  }
  assert.strictEqual(expectedProducts, getAllProductPaths().length, 'CSV product inventory must match the URL registry');
  assert.strictEqual(productsBySku.size, 0, 'Product JSON-LD contains SKUs not represented by the generated product CSV files');
  return expectedProducts;
}


function assertLlmsProductLinks() {
  const content = fs.readFileSync(path.join(root, 'llms.txt'), 'utf8');
  const startMarker = '<!-- PRODUCT_PAGES_START -->';
  const endMarker = '<!-- PRODUCT_PAGES_END -->';
  const start = content.indexOf(startMarker);
  const end = content.indexOf(endMarker);
  assert(start !== -1 && end > start, 'llms.txt: product section markers are missing or invalid');
  const section = content.slice(start + startMarker.length, end);
  assert(!/\bundefined\b|null/i.test(section), 'llms.txt: product section contains undefined/null labels');
  const links = [...section.matchAll(/^- \[([^\]]+)\]\((https?:\/\/[^)]+)\)$/gm)];
  const expectedLinks = getAllProductPaths().length;
  assert.strictEqual(links.length, expectedLinks, 'llms.txt: product link count must match the URL registry');
  assert.strictEqual(new Set(links.map(match => match[2])).size, expectedLinks, 'llms.txt: duplicate product URLs');
  const labels = new Set(links.map(match => match[1]));
  let expected = 0;
  for (const csvFile of PRODUCT_CSV_FILES) {
    for (const row of readCsv(csvFile)) {
      expected += 1;
      assert(labels.has(String(row.name || '').trim()), 'llms.txt: missing CSV product name for SKU ' + row.id);
    }
  }
  assert.strictEqual(expected, expectedLinks, 'llms.txt: CSV product inventory must match the URL registry');
}


function assertSeries1450LadderCatalog() {
  const parentPath = 'series/1-450-3-7-94/lestnicy.html';
  const parent = fs.readFileSync(path.join(root, parentPath), 'utf8');
  assert.strictEqual((parent.match(/class="series-product-card"/g) || []).length, 6, 'series 1.450.3-7.94: expected six ladder family cards');
  const seriesLanding = fs.readFileSync(path.join(root, 'seriya-1-450-3-7-94.html'), 'utf8');
  assert(seriesLanding.includes('src="/images/lgv/vid-card-v2.webp"'), 'LGV series landing card must use the refreshed card thumbnail');
  const homePage = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert(homePage.includes('src="images/lgv/vid-card-v2.webp"'), 'LGV homepage card must use the refreshed card thumbnail');
  assert(!homePage.includes('src="images/lgv/vid-card.png"'), 'LGV homepage must not use the obsolete card thumbnail');
  const families = [
    { code: 'LGV', prefix: 'ЛГВ', id: 'lestnicy-lgv-seriya-1-450-3-7-94', csv: 'data/lgv-products.csv', page: 'lestnitsy-lgv-seriya-1-450-3-7-94.html' },
    { code: 'LGF', prefix: 'ЛГФ', id: 'lestnicy-lgf-seriya-1-450-3-7-94', csv: 'data/lgf-products-seriya-1-450-3-7-94.csv', page: 'series/1-450-3-7-94/lestnicy-lgf.html' },
    { code: 'LGR', prefix: 'ЛГР', id: 'lestnicy-lgr-seriya-1-450-3-7-94', csv: 'data/lgr-products-seriya-1-450-3-7-94.csv', page: 'series/1-450-3-7-94/lestnicy-lgr.html' },
    { code: 'LXF', prefix: 'ЛХФ', id: 'lestnicy-lxf-seriya-1-450-3-7-94', csv: 'data/lxf-products-seriya-1-450-3-7-94.csv', page: 'series/1-450-3-7-94/lestnicy-lxf.html' },
    { code: 'LXV', prefix: 'ЛХВ', id: 'lestnicy-lxv-seriya-1-450-3-7-94', csv: 'data/lxv-products-seriya-1-450-3-7-94.csv', page: 'series/1-450-3-7-94/lestnicy-lxv.html' },
    { code: 'LXR', prefix: 'ЛХР', id: 'lestnicy-lxr-seriya-1-450-3-7-94', csv: 'data/lxr-products-seriya-1-450-3-7-94.csv', page: 'series/1-450-3-7-94/lestnicy-lxr.html' }
  ];
  for (const family of families) {
    const folder = family.code.toLowerCase();
    const fullImage = 'images/' + folder + '/vid-1.webp';
    const cardImage = family.code === 'LGV' ? 'images/lgv/vid-card-v2.webp' : 'images/' + folder + '/vid-card.webp';
    const searchImage = 'images/' + folder + '/vid-search.webp';
    for (const image of ['images/' + folder + '/vid-1.png', fullImage, cardImage, searchImage]) {
      assert(fs.existsSync(path.join(root, image)), family.code + ': missing generated image ' + image);
    }
    assert(parent.includes('src="/' + cardImage + '"'), family.code + ': family chooser card must use its own card image');
    const rows = readCsv(family.csv);
    assert.strictEqual(rows.length, 21, family.code + ': expected 21 ladder models');
    const page = fs.readFileSync(path.join(root, family.page), 'utf8');
    assert(page.includes(fullImage), family.code + ': catalog main image/gallery must use its own full-size image');
    if (family.code === 'LXR') {
      for (const angle of ['45', '60']) {
        assert(fs.existsSync(path.join(root, 'images/lxr/chertezh-' + angle + '-source.jpeg')), 'LXR: original ' + angle + ' drawing source is missing');
        assert(fs.existsSync(path.join(root, 'images/lxr/chertezh-' + angle + '.webp')), 'LXR: converted ' + angle + ' drawing is missing');
        assert(page.includes('images/lxr/chertezh-' + angle + '.webp'), 'LXR: catalog must offer the original ' + angle + ' drawing');
      }
      assert(!page.includes('ladder-drawing-lhr.webp'), 'LXR: catalog must not use the old cropped drawing');
    }
    if (family.code === 'LXV') assert(page.includes('foto-lxv-awstroy.webp'), 'LXV catalog gallery must retain its approved photo');
    if (family.code !== 'LGV') {
      assert(page.includes('id="nomenclature-container"'), family.code + ': nomenclature table container is missing');
      assert(page.includes('Номенклатура — 21 исполнение'), family.code + ': nomenclature heading is missing');
      assert(page.includes('data-angle-filter="45"') && page.includes('data-angle-filter="60"'), family.code + ': angle filters are missing');
    }
    assert(page.includes('name="robots" content="index, follow"'), family.code + ': category page must be indexable');
    const group = JSON.parse(fs.readFileSync(path.join(root, 'data/product-groups/' + family.id + '.json'), 'utf8'));
    assert.strictEqual(group.schemaImage, fullImage, family.code + ': Product schema must use its own full-size image');
    assert.strictEqual(group.schemaImageFromMainImage, true, family.code + ': Product schema must inherit main image');
    if (family.code === 'LGV') {
      for (const row of rows) {
        assert.strictEqual(row.image, cardImage, 'LGV: CSV table thumbnail must use its own card image for ' + row.id);
        assert.strictEqual(String(row.images || '').split(';')[0], fullImage, 'LGV: product gallery must start with its own full-size image for ' + row.id);
        assert.strictEqual(String(row.images || '').split(';').filter(image => image === fullImage || image === 'images/lgv/vid-1.png').length, 1, 'LGV: product gallery must contain the new Вид 1 only once for ' + row.id);
        assert(!String(row.images || '').split(';').includes('images/lgv/vid-1.png'), 'LGV: product gallery must not repeat Вид 1 as a PNG for ' + row.id);
        const entry = productUrlRegistry.products[family.id] && productUrlRegistry.products[family.id][row.id];
        assert(entry && entry.path, 'LGV: URL registry entry missing for ' + row.id);
        const htmlPath = path.join(root, entry.path.replace(/^\/+/, ''));
        assert(fs.existsSync(htmlPath), 'LGV: generated product page missing for ' + row.id);
        const html = fs.readFileSync(htmlPath, 'utf8');
        assert(html.includes('../../' + fullImage), 'LGV: product gallery must use its own full-size image for ' + row.id);
        if (family.code === 'LXV') {
        const expectedDrawing = 'images/series-1-450-3-7-94/chertezh-lxv-' + row.angle + '-awstroy.webp';
        const rowImages = String(row.images || '').split(';').filter(Boolean);
        assert.deepStrictEqual(rowImages, [fullImage, expectedDrawing], 'LXV: product gallery must contain only Вид 1 and the matching angle drawing for ' + row.id);
        assert(html.includes('../../' + expectedDrawing), 'LXV: product page must use the matching original AWStroy drawing for ' + row.id);
        assert(!html.includes('foto-lxv-awstroy.webp') && !html.includes('изображение 2'), 'LXV: product page must not contain the irrelevant second image for ' + row.id);
      }
      const product = jsonLdObjects(html, entry.path).find(item => item && item['@type'] === 'Product');
        assert(product && String(product.image || '').includes('/' + fullImage), 'LGV: Product JSON-LD must use its own full-size image for ' + row.id);
      }
      continue;
    }
    for (const row of rows) {
      assert.strictEqual(row.image, cardImage, family.code + ': CSV table thumbnail must use its own card image for ' + row.id);
      assert.strictEqual(String(row.images || '').split(';')[0], fullImage, family.code + ': product gallery must start with its own full-size image for ' + row.id);
      const entry = productUrlRegistry.products[family.id] && productUrlRegistry.products[family.id][row.id];
      assert(entry && entry.path, family.code + ': URL registry entry missing for ' + row.id);
      if (family.code !== 'LGV') assert(page.includes('href="' + entry.path + '"'), family.code + ': category page link missing for ' + row.id);
      const htmlPath = path.join(root, entry.path.replace(/^\/+/, ''));
      assert(fs.existsSync(htmlPath), family.code + ': generated product page missing for ' + row.id);
      const html = fs.readFileSync(htmlPath, 'utf8');
      assert(html.includes('Лестница ' + family.prefix + ' ' + row.id.slice(4)), family.code + ': product model missing from page ' + row.id);
      assert(html.includes('../../' + fullImage), family.code + ': product gallery must use its own full-size image for ' + row.id);
      if (family.code === 'LGF') {
        const expectedDrawing = 'images/series-1-450-3-7-94/chertezh-lgf-' + row.angle + '-awstroy.webp';
        const rowImages = String(row.images || '').split(';').filter(Boolean);
        assert.deepStrictEqual(rowImages, [fullImage, expectedDrawing], 'LGF: product gallery must contain Вид 1 and only the matching angle drawing for ' + row.id);
        assert(html.includes('../../' + expectedDrawing), 'LGF: product page must use the matching original AWStroy drawing for ' + row.id);
        assert(!html.includes('chertezh-lg-45-1.webp') && !html.includes('chertezh-lg-60-1.webp'), 'LGF: product page must not use the unrelated generic drawing for ' + row.id);
        assert(!html.includes('chertezh-stupen-f.webp') && !html.includes('Ступени</button>'), 'LGF: product page must not show the unrelated stair-step gallery item for ' + row.id);
      }
      if (family.code === 'LXR') {
        const expectedDrawing = 'images/lxr/chertezh-' + row.angle + '.webp';
        const rowImages = String(row.images || '').split(';').filter(Boolean);
        assert.deepStrictEqual(rowImages, [fullImage, expectedDrawing], 'LXR: product gallery must contain only Вид 1 and the matching original angle drawing for ' + row.id);
        assert(html.includes('../../' + expectedDrawing), 'LXR: product page must use the matching original drawing for ' + row.id);
        assert(!html.includes('ladder-photo-lgr-lhr.webp') && !html.includes('ladder-drawing-lhr.webp') && !html.includes('изображение 2'), 'LXR: product page must not contain the unrelated photo or old cropped drawing for ' + row.id);
      }
      const product = jsonLdObjects(html, entry.path).find(item => item && item['@type'] === 'Product');
      assert(product, family.code + ': Product JSON-LD object missing for ' + row.id);
      assert(String(product.image || '').includes('/' + fullImage), family.code + ': Product JSON-LD must use its own full-size image for ' + row.id);
      const csvPrice = Number(String(row.price || '').replace(/[^\d.,-]/g, '').replace(',', '.'));
      if (csvPrice > 0) {
        assert(product.offers, family.code + ': explicit CSV price Offer missing for ' + row.id);
        assert.strictEqual(Number(product.offers.price), csvPrice, family.code + ': Product JSON-LD price differs from CSV for ' + row.id);
        assert(!html.includes('Цена по запросу'), family.code + ': explicit price is incorrectly shown as by request for ' + row.id);
      }
      assert(html.includes('<td>Горизонтальная проекция L</td><td>' + row.length + ' см</td>'), family.code + ': horizontal projection differs from CSV for ' + row.id);
      assert(html.includes('<td>Габарит B по чертежу</td><td>' + (Number(row.width) * 10) + ' мм</td>'), family.code + ': drawing width differs from CSV for ' + row.id);
      if (family.code === 'LGF' || family.code === 'LGR') assert(html.includes('<td>Ширина по номенклатуре Вл</td><td>' + row.description + '</td>'), family.code + ': nominal width differs from CSV for ' + row.id);
      assert(html.includes('.mp-stock{display:none!important}'), family.code + ': unconfirmed stock label must be hidden for ' + row.id);
    }
  }
}

// Keep the СХ pilot limited to dimensions supported by multiple open catalogues.
function assertSeries1450ColdFormedStairCatalog() {
  const csvFile = 'data/sx-products-seriya-1-450-3-7-94.csv';
  const pagePath = 'series/1-450-3-7-94/stremyanki-skh.html';
  const groupId = 'stremyanki-skh-seriya-14503-794';
  const page = fs.readFileSync(path.join(root, pagePath), 'utf8');
  const rows = readCsv(csvFile);

  assert.strictEqual(rows.length, 10, 'СХ: expected ten standard sizes');
  assert(page.includes('name="robots" content="index, follow"'), 'СХ category must be indexable');
  assert(page.includes('https://stremyanki-dlya-kolodcev.ru/' + pagePath), 'СХ category canonical URL is missing');
  assert.strictEqual((page.match(/<tr id="item-SX-/g) || []).length, 10, 'СХ category table must list ten models');
  assert(page.includes('images/ssg1/vid-1.webp'), 'СХ category must reuse the approved SG product photo');
  assert(page.includes('images/stremyanki-skh/chertezh-1.webp'), 'СХ category must include the original AWStroy drawing');
  assert(!/пожарных стремянок СГ|модели СГ/.test(page), 'СХ category must not retain SG copy');

  for (const row of rows) {
    const entry = productUrlRegistry.products[groupId] && productUrlRegistry.products[groupId][row.id];
    assert(entry && entry.path, 'СХ URL registry entry missing for ' + row.id);
    assert(page.includes('href="' + entry.path + '"'), 'СХ category link missing for ' + row.id);

    const productPath = path.resolve(root, '.' + entry.path);
    assert(fs.existsSync(productPath), 'СХ product page missing for ' + row.id);
    const html = fs.readFileSync(productPath, 'utf8');
    const product = jsonLdObjects(html, entry.path).find(item => item && item['@type'] === 'Product');
    assert(product, 'СХ Product JSON-LD missing for ' + row.id);
    assert.strictEqual(String(product.sku), row.id, 'СХ Product SKU differs from CSV for ' + row.id);
    assert(html.includes('Стремянка СХ-' + row.id.slice(3)), 'СХ model label missing for ' + row.id);
    assert(html.includes('Наличие уточняется при заказе'), 'СХ availability must not be presented as confirmed stock');
    assert(html.includes('images/ssg1/vid-1.webp'), 'СХ product page must reuse the SG product photo for ' + row.id);
    assert(html.includes('images/stremyanki-skh/chertezh-1.webp'), 'СХ product page must include the AWStroy drawing for ' + row.id);
    const offers = Array.isArray(product.offers) ? product.offers[0] : product.offers;
    assert.strictEqual(Number(offers && offers.price), Number(row.price), 'СХ Product price differs from CSV for ' + row.id);
    assert(!/200\s*руб\s*\/\s*кг|масса\s*\*\s*200/i.test(html), 'Internal pricing formula must not appear on the SX product page');
  }
}

function assertSeries1450OPTGCatalog() {
  const csvFile = 'data/optg-products.csv';
  const pagePath = 'series/1-450-3-7-94/ograzhdeniya-optg.html';
  const groupId = 'ograzhdenie-optg-seriya-14503-794';
  const page = fs.readFileSync(path.join(root, pagePath), 'utf8');
  const rows = readCsv(csvFile);
  assert.strictEqual(rows.length, 4, 'ОПТГ: expected four product executions');
  assert(page.includes('id="nomenclature-container"'), 'ОПТГ: nomenclature container is missing');
  assert.strictEqual((page.match(/<tr id="item-OPTG-/g) || []).length, 4, 'ОПТГ: table must list four models');
  assert(page.includes('id="mainImageWrapper"') && page.includes('class="characteristics-list"'), 'ОПТГ: top information block is incomplete');
  assert(page.includes('/images/ograzhdeniya-ploshchadok/vid-1.webp') && page.includes('/images/ograzhdeniya-ploshchadok/vid-2.webp') && page.includes('images/ograzhdenie-optg/chertezh.webp'), 'ОПТГ: both views or original drawing are missing');
  assert(page.includes('Ширина B') && page.includes('Высота H'), 'ОПТГ: width/height labels are missing');
  assert(!page.includes('L1, мм') && !page.includes('n, шт'), 'ОПТГ: unrelated dimensions must not be shown');
  assert(!/рублей за килограмм|масса изделия\s*[×x*]\s*200|стоимость рассчитывается по массе/i.test(page), 'ОПТГ: confidential pricing method must not be public');
  for (const row of rows) {
    const entry = productUrlRegistry.products[groupId] && productUrlRegistry.products[groupId][row.id];
    assert(entry && entry.path, 'ОПТГ URL registry entry missing for ' + row.id);
    assert(page.includes('href="' + entry.path + '"'), 'ОПТГ group table link missing for ' + row.id);
    const productPath = path.join(root, entry.path.replace(/^[/]+/, ''));
    assert(fs.existsSync(productPath), 'ОПТГ product page missing for ' + row.id);
    const html = fs.readFileSync(productPath, 'utf8');
    const product = jsonLdObjects(html, entry.path).find(item => item && item['@type'] === 'Product');
    assert(product, 'ОПТГ Product JSON-LD missing for ' + row.id);
    assert.strictEqual(String(product.sku), row.id, 'ОПТГ Product SKU differs from CSV for ' + row.id);
    assert.strictEqual(Number(product.offers && product.offers.price), Number(row.price), 'ОПТГ Product JSON-LD price differs from CSV for ' + row.id);
    assert(html.includes('../../images/ograzhdeniya-ploshchadok/vid-1.webp') && html.includes('../../images/ograzhdeniya-ploshchadok/vid-2.webp') && html.includes('../../images/ograzhdenie-optg/chertezh.webp'), 'ОПТГ product gallery is incomplete for ' + row.id);
    assert(html.includes('<td>Ширина B</td><td>' + (Number(row.length) * 10) + ' мм</td>'), 'ОПТГ width differs from CSV for ' + row.id);
    assert(html.includes('<td>Высота H</td><td>' + row.height_mm + ' мм</td>'), 'ОПТГ height differs from CSV for ' + row.id);
    assert(html.includes('<td>Масса</td><td>' + Number(row.weight).toFixed(2).replace('.', ',') + ' кг</td>'), 'ОПТГ mass differs from CSV for ' + row.id);
    assert(html.includes(row.material) && html.includes(row.description), 'ОПТГ material/dimensions missing for ' + row.id);
    assert(html.includes('<h3>Монтаж</h3>'), 'ОПТГ installation section missing for ' + row.id);
    assert(Number(row.price) > 0 && html.includes('data-price="' + Number(row.price) + '"'), 'ОПТГ final price missing for ' + row.id);
    assert(!html.includes('Цена по запросу'), 'ОПТГ price-by-request text must not appear for ' + row.id);
    assert(!/рублей за килограмм|масса изделия\s*[×x*]\s*200|стоимость рассчитывается по массе/i.test(html), 'ОПТГ confidential pricing method must not be public');
    const images = String(row.images || row.image || '').split(';').map(value => value.trim()).filter(Boolean);
    assert.strictEqual(images.length, 3, 'ОПТГ must use two shared views and one drawing for ' + row.id);
    for (const image of images) {
      assert(fs.existsSync(path.join(root, image)), 'ОПТГ missing product image ' + image);
      assert(html.includes('../../' + image), 'ОПТГ product gallery does not use ' + image + ' for ' + row.id);
    }
  }
}

function assertSeries1450OPTHCatalog() {
  const csvFile = 'data/opth-products.csv';
  const pagePath = 'series/1-450-3-7-94/ograzhdeniya-opth.html';
  const groupId = 'ograzhdenie-opth-seriya-14503-794';
  const page = fs.readFileSync(path.join(root, pagePath), 'utf8');
  const rows = readCsv(csvFile);
  assert.strictEqual(rows.length, 4, 'ОПТХ: expected four product executions');
  assert(page.includes('id="nomenclature-container"'), 'ОПТХ: nomenclature container is missing');
  assert.strictEqual((page.match(/<tr id="item-OPTH-/g) || []).length, 4, 'ОПТХ: table must list four models');
  assert(page.includes('id="mainImageWrapper"') && page.includes('class="characteristics-list"'), 'ОПТХ: top information block is incomplete');
  assert(page.includes('/images/ograzhdeniya-ploshchadok/vid-1.webp') && page.includes('/images/ograzhdeniya-ploshchadok/vid-2.webp') && page.includes('images/ograzhdenie-opth/chertezh.webp'), 'ОПТХ: both views or original drawing are missing');
  assert(page.includes('Ширина B') && page.includes('Высота H'), 'ОПТХ: width/height labels are missing');
  assert(page.includes('холодногнутого') && page.includes('50 × 2,5 мм'), 'ОПТХ: cold-formed profile specifications are missing');
  assert(!/рублей за килограмм|масса изделия\s*[×x*]\s*200|стоимость рассчитывается по массе/i.test(page), 'ОПТХ: confidential pricing method must not be public');
  for (const row of rows) {
    const entry = productUrlRegistry.products[groupId] && productUrlRegistry.products[groupId][row.id];
    assert(entry && entry.path, 'ОПТХ URL registry entry missing for ' + row.id);
    assert(page.includes('href="' + entry.path + '"'), 'ОПТХ group table link missing for ' + row.id);
    const productPath = path.join(root, entry.path.replace(/^[/]+/, ''));
    assert(fs.existsSync(productPath), 'ОПТХ product page missing for ' + row.id);
    const html = fs.readFileSync(productPath, 'utf8');
    const product = jsonLdObjects(html, entry.path).find(item => item && item['@type'] === 'Product');
    assert(product, 'ОПТХ Product JSON-LD missing for ' + row.id);
    assert.strictEqual(String(product.sku), row.id, 'ОПТХ Product SKU differs from CSV for ' + row.id);
    assert.strictEqual(Number(product.offers && product.offers.price), Number(row.price), 'ОПТХ Product JSON-LD price differs from CSV for ' + row.id);
    assert(html.includes('../../images/ograzhdeniya-ploshchadok/vid-1.webp') && html.includes('../../images/ograzhdeniya-ploshchadok/vid-2.webp') && html.includes('../../images/ograzhdenie-opth/chertezh.webp'), 'ОПТХ product gallery is incomplete for ' + row.id);
    assert(html.includes('<td>Ширина B</td><td>' + (Number(row.length) * 10) + ' мм</td>'), 'ОПТХ width differs from CSV for ' + row.id);
    assert(html.includes('<td>Высота H</td><td>' + row.height_mm + ' мм</td>'), 'ОПТХ height differs from CSV for ' + row.id);
    assert(html.includes('<td>Масса</td><td>' + Number(row.weight).toFixed(2).replace('.', ',') + ' кг</td>'), 'ОПТХ mass differs from CSV for ' + row.id);
    assert(html.includes(row.material) && html.includes(row.description), 'ОПТХ material/dimensions missing for ' + row.id);
    assert(html.includes('<h3>Монтаж</h3>'), 'ОПТХ installation section missing for ' + row.id);
    assert(Number(row.price) > 0 && html.includes('data-price="' + Number(row.price) + '"'), 'ОПТХ final price missing for ' + row.id);
    assert(!html.includes('Цена по запросу'), 'ОПТХ price-by-request text must not appear for ' + row.id);
    assert(!/рублей за килограмм|масса изделия\s*[×x*]\s*200|стоимость рассчитывается по массе/i.test(html), 'ОПТХ confidential pricing method must not be public');
    const images = String(row.images || row.image || '').split(';').map(value => value.trim()).filter(Boolean);
    assert.strictEqual(images.length, 3, 'ОПТХ must use two shared views and one drawing for ' + row.id);
    for (const image of images) {
      assert(fs.existsSync(path.join(root, image)), 'ОПТХ missing product image ' + image);
      assert(html.includes('../../' + image), 'ОПТХ product gallery does not use ' + image + ' for ' + row.id);
    }
  }
}

function assertSeries1450PlatformCatalog() {
  const families = [
    { code: 'PHF', id: 'ploshchadki-phf-seriya-1-450-3-7-94', csv: 'data/phf-products-seriya-1-450-3-7-94.csv', page: 'series/1-450-3-7-94/ploshchadki-phf.html', count: 24 },
    { code: 'PHV', id: 'ploshchadki-phv-seriya-1-450-3-7-94', csv: 'data/phv-products-seriya-1-450-3-7-94.csv', page: 'series/1-450-3-7-94/ploshchadki-phv.html', count: 24 },
    { code: 'PHR', id: 'ploshchadki-phr-seriya-1-450-3-7-94', csv: 'data/phr-products-seriya-1-450-3-7-94.csv', page: 'series/1-450-3-7-94/ploshchadki-phr.html', count: 24 },
    { code: 'PGF', id: 'ploshchadki-pgf-seriya-1-450-3-7-94', csv: 'data/pgf-products-seriya-1-450-3-7-94.csv', page: 'series/1-450-3-7-94/ploshchadki-pgf.html', count: 12 },
    { code: 'PGV', id: 'ploshchadki-pgv-seriya-1-450-3-7-94', csv: 'data/pgv-products-seriya-1-450-3-7-94.csv', page: 'series/1-450-3-7-94/ploshchadki-pgv.html', count: 24 },
    { code: 'PGR', id: 'ploshchadki-pgr-seriya-1-450-3-7-94', csv: 'data/pgr-products-seriya-1-450-3-7-94.csv', page: 'series/1-450-3-7-94/ploshchadki-pgr.html', count: 24 }
  ];
  const parent = fs.readFileSync(path.join(root, 'series/1-450-3-7-94/ploshchadki.html'), 'utf8');
  assert.strictEqual((parent.match(/class="series-product-card"/g) || []).length, 6, 'series 1.450.3-7.94: expected six platform family cards');
  const sharedPhoto = 'images/ploshchadki/vid-1.webp';
  for (const family of families) {
    const folder = family.code.toLowerCase();
    const fullImage = 'images/' + folder + '/vid-1.webp';
    const cardImage = 'images/' + folder + '/vid-card.webp';
    const searchImage = 'images/' + folder + '/vid-search.webp';
    for (const image of ['images/' + folder + '/vid-1.png', fullImage, cardImage, searchImage]) {
      assert(fs.existsSync(path.join(root, image)), family.code + ': missing generated group image ' + image);
    }
    assert(parent.includes('src="/' + cardImage + '"'), family.code + ': family chooser card must use its own card image');
    const rows = readCsv(family.csv);
    assert.strictEqual(rows.length, family.count, family.code + ': unexpected platform model count');
    const page = fs.readFileSync(path.join(root, family.page), 'utf8');
    const categoryRows = page.match(new RegExp('<tr[^>]*id="item-' + family.code + '-', 'g')) || [];
    assert.strictEqual(categoryRows.length, family.count, family.code + ': category table row count differs from CSV');
    assert(page.includes('name="robots" content="index, follow"'), family.code + ': platform category page must be indexable');
    assert(page.includes('srcset="/' + fullImage + '"'), family.code + ': main image must prefer its own WebP');
    assert(page.includes('src="/images/' + folder + '/vid-1.png"'), family.code + ': main image must retain its own PNG fallback');
    assert(page.includes('src="/' + cardImage + '"'), family.code + ': table must use its own optimized thumbnail');
    assert(page.includes('/' + fullImage), family.code + ': gallery must include its own full-size view');
    assert(page.includes('/' + sharedPhoto), family.code + ': original shared photo must remain in the gallery');
    assert(page.includes('/images/' + folder + '/chertezh.webp'), family.code + ': its own WebP drawing must remain in the viewer');
    assert(fs.existsSync(path.join(root, 'images/' + folder + '/chertezh.png')), family.code + ': original drawing must be preserved');
    assert(fs.existsSync(path.join(root, 'images/' + folder + '/chertezh.webp')), family.code + ': WebP drawing must exist');
    const group = JSON.parse(fs.readFileSync(path.join(root, 'data/product-groups/ploshchadki-' + folder + '-seriya-1-450-3-7-94.json'), 'utf8'));
    assert.strictEqual(group.schemaImage, fullImage, family.code + ': Product schema must use group-specific full-size image');
    assert.strictEqual(group.schemaImageFromMainImage, true, family.code + ': Product schema must inherit main image');
    rows.forEach(row => {
      assert.strictEqual(row.image, cardImage, row.id + ': table thumbnail must use its own card image');
      const images = String(row.images || '').split(';').map(value => value.trim()).filter(Boolean);
      assert.strictEqual(images[0], fullImage, row.id + ': product gallery must start with group-specific full-size image');
      assert(images.includes(sharedPhoto), row.id + ': shared original photo must remain in product gallery');
      assert(images.includes('images/' + folder + '/chertezh.webp'), row.id + ': own drawing must remain in product gallery');
    });
    for (const row of rows) {
      const entry = productUrlRegistry.products[family.id] && productUrlRegistry.products[family.id][row.id];
      assert(entry && entry.path, family.code + ': URL registry entry missing for ' + row.id);
      assert(page.includes('href="' + entry.path + '"'), family.code + ': category page link missing for ' + row.id);
      assert(page.includes('src="/' + row.image + '"'), family.code + ': catalog thumbnail missing for ' + row.id);
      const relativePath = entry.path.startsWith('/') ? entry.path.slice(1) : entry.path;
      const htmlPath = path.join(root, relativePath);
      assert(fs.existsSync(htmlPath), family.code + ': generated product page missing for ' + row.id);
      const html = fs.readFileSync(htmlPath, 'utf8');
      const model = row.name.split('Площадка ')[1].split(' серия')[0];
      assert(html.includes('Площадка ' + model), family.code + ': product model missing from page ' + row.id);
      assert(html.includes('application/ld+json'), family.code + ': Product JSON-LD missing for ' + row.id);
      assert(html.includes('../../' + fullImage), family.code + ': product gallery must use its own full-size image for ' + row.id);
      const product = jsonLdObjects(html, entry.path).find(item => item && item['@type'] === 'Product');
      assert(product && String(product.image || '').includes('/' + fullImage), family.code + ': Product JSON-LD image must use its own full-size image for ' + row.id);
      assert(html.includes('<td>Длина L</td><td>' + (Number(row.length) * 10) + ' мм</td>'), family.code + ': length differs from CSV for ' + row.id);
      assert(html.includes('<td>Ширина B</td><td>' + (Number(row.width) * 10) + ' мм</td>'), family.code + ': width differs from CSV for ' + row.id);
      assert(html.includes('<td>Масса</td><td>' + Number(row.weight).toFixed(2).replace('.', ',') + ' кг</td>'), family.code + ': mass differs from CSV for ' + row.id);
      assert(html.includes(row.material), family.code + ': profile/deck material missing for ' + row.id);
      assert(html.includes(row.description), family.code + ': drawing dimensions missing for ' + row.id);
      assert(Number(row.price) > 0, family.code + ': final price missing in CSV for ' + row.id);
      assert(html.includes('data-price="' + Number(row.price) + '"'), family.code + ': final price missing from product page for ' + row.id);
      assert(!html.includes('Цена по запросу'), family.code + ': price-by-request text must not appear for ' + row.id);
      const images = String(row.images || row.image || '').split(';').map(value => value.trim()).filter(Boolean);
      assert(images.length >= 3, family.code + ': group view, shared photo and drawing must be configured for ' + row.id);
      for (const image of images) {
        assert(fs.existsSync(path.join(root, image)), family.code + ': missing product image ' + image);
        assert(html.includes('../../' + image), family.code + ': product gallery does not use ' + image + ' for ' + row.id);
      }
      assert(html.includes('.mp-stock{display:none!important}'), family.code + ': unconfirmed stock label must be hidden for ' + row.id);
    }
  }
}

function assertSeries1450AdditionalNoindexCatalogs() {
  const sitemap = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
  const catalogs = [
    { file: 'series/1-450-3-7-94/svyazi.html', count: 5, label: 'ties' }
  ];

  for (const catalog of catalogs) {
    const html = fs.readFileSync(path.join(root, catalog.file), 'utf8');
    assert(html.includes('name="robots" content="index, follow"'), catalog.label + ': category must be indexable');
    assert(sitemap.includes('/' + catalog.file), catalog.label + ': indexable category must be in sitemap');
    if (catalog.redirect) {
      assert(html.includes('http-equiv="refresh"') && html.includes('/seriya-1-450-3-7-94.html'), 'transition platforms: legacy URL must redirect to the series index');
      continue;
    }

    let productPaths = [];
    if (catalog.label === 'ties') {
      const rows = readCsv('data/svyazi-svg-products-seriya-1-450-3-7-94.csv');
      assert.strictEqual(rows.length, catalog.count, 'ties: expected five CSV executions');
      assert(html.includes('id="nomenclature-container"') && html.includes('nomenclature-table--compact'), 'ties: LGV-style nomenclature table is missing');
      assert(!html.includes('series-product-card'), 'ties: legacy simplified product cards must be removed');
      for (const row of rows) {
        const rowMatch = html.match(new RegExp('<tr id="item-' + row.id + '">[\\s\\S]*?<\\/tr>'));
        assert(rowMatch, 'ties: nomenclature row is missing for ' + row.id);
        assert(Number(row.price) > 0, 'ties: final price must be present in CSV for ' + row.id);
        assert(rowMatch[0].includes('data-price="' + Number(row.price) + '"'), 'ties: cart price differs from CSV for ' + row.id);
        assert(rowMatch[0].includes('data-item-id="' + row.id + '"'), 'ties: cart ID differs from CSV for ' + row.id);
        const displayedPrice = rowMatch[0].match(/<td(?: class="price-cell")?>([^<]+) руб\.<\/td>/);
        assert(displayedPrice && displayedPrice[1].replace(/[^\d]/g, '') === String(Number(row.price)), 'ties: displayed price differs from CSV for ' + row.id);
        assert(rowMatch[0].includes('/images/series-1-450-3-7-94/svyazi.svg'), 'ties: SVG thumbnail is missing for ' + row.id);
        const link = rowMatch[0].match(/href=["'](\/products\/[^"']+)["']/);
        assert(link, 'ties: product link is missing for ' + row.id);
        productPaths.push(link[1]);
      }
      assert(!html.includes('по запросу'), 'ties: public catalog must not show request-only pricing');
      assert(html.includes('Связи СВГ серии 1.450.3-7.94'), 'ties: catalog heading must use Cyrillic СВГ');
      assert.strictEqual(new Set(productPaths).size, catalog.count, 'ties: duplicate product links');
    } else {
      const cardStarts = [...html.matchAll(/<article\b[^>]*class=["'][^"']*series-product-card[^"']*["'][^>]*>/gi)];
      assert.strictEqual(cardStarts.length, catalog.count, catalog.label + ': unexpected model card count');
      productPaths = cardStarts.map((match, index) => {
        const cardEnd = cardStarts[index + 1]?.index ?? html.length;
        const cardHtml = html.slice(match.index, cardEnd);
        const links = [...cardHtml.matchAll(/href=["']([^"']+)["']/gi)].map(item => item[1]);
        const productPath = links.find(href => href.startsWith('/products/'));
        assert(productPath, catalog.label + ': product card ' + (index + 1) + ' has no product link');
        return productPath;
      });
      assert.strictEqual(new Set(productPaths).size, catalog.count, catalog.label + ': duplicate product links');
    }

    for (const productPath of productPaths) {
      assert(productPath.startsWith('/products/'), catalog.label + ': unexpected product URL ' + productPath);
      const relative = productPath.slice(1);
      const absolute = path.resolve(root, relative);
      assert(absolute.startsWith(root + path.sep), catalog.label + ': product path escapes repository root');
      assert(fs.existsSync(absolute), catalog.label + ': product page is missing: ' + productPath);
      assert(sitemap.includes(productPath), catalog.label + ': indexable product page must be in sitemap: ' + productPath);
      const productHtml = fs.readFileSync(absolute, 'utf8');
      if (catalog.label === 'ties') assert(/<meta\b[^>]*name=["']robots["'][^>]*content=["']index, follow["']/i.test(productHtml), 'ties: product page must be indexable: ' + productPath);
      if (catalog.label === 'ties') {
        assert(/<h1[^>]*>Связь СВ[12]Г-/.test(productHtml), 'ties: product title must use the approved Cyrillic model designation: ' + productPath);
        assert(!productHtml.includes('Цена по запросу'), 'ties: product page must show its final price: ' + productPath);
        assert(productHtml.includes('/images/series-1-450-3-7-94/svyazi.svg'), 'ties: product SVG must be present: ' + productPath);
      }
    }
  }
}

function assertSeries1450TransitionPlatformCatalogs() {
  const sitemap = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
  const groups = [
    { code: 'P1', title: 'П1', id: 'perehodnye-ploshchadki-p1-seriya-1-450-3-7-94', csv: 'data/perehodnye-ploshchadki-p1-products.csv', page: 'series/1-450-3-7-94/perehodnye-ploshchadki-p1.html', image: 'images/series-1-450-3-7-94/perehodnye-ploshchadki/p1.webp', models: ['П1Х-7', 'П1Х-9', 'П1Г-7', 'П1Г-9'] },
    { code: 'P2', title: 'П2', id: 'perehodnye-ploshchadki-p2-seriya-1-450-3-7-94', csv: 'data/perehodnye-ploshchadki-p2-products.csv', page: 'series/1-450-3-7-94/perehodnye-ploshchadki-p2.html', image: 'images/series-1-450-3-7-94/perehodnye-ploshchadki/p2.webp', models: ['П2Х-7', 'П2Х-9', 'П2Г-7', 'П2Г-9'] }
  ];
  for (const group of groups) {
    const rows = readCsv(group.csv);
    assert.strictEqual(rows.length, 4, group.code + ': expected four executions');
    const page = fs.readFileSync(path.join(root, group.page), 'utf8');
    assert(page.includes('name="robots" content="index, follow"'), group.code + ': catalog must be indexable');
    assert(sitemap.includes('/' + group.page), group.code + ': catalog must be in sitemap');
    assert(page.includes('src="' + group.image + '"') && page.includes('src="/' + group.image + '"'), group.code + ': technical view must be used in the hero and table');
    const sourceImage = group.image.replace(/\.webp$/i, '.png');
    assert(fs.existsSync(path.join(root, sourceImage)) && fs.existsSync(path.join(root, group.image)), group.code + ': permanent PNG source and generated WebP must exist');
    assert(page.includes('<th>Ширина B, мм</th><th>Высота H, мм</th><th>Длина, мм</th>'), group.code + ': catalog must show only the approved three dimensions');
    assert(page.includes('Техническая визуализация переходной площадки ' + group.title), group.code + ': image must not be described as a photograph');
    const schemaMatch = page.match(/<script type="application\/ld\+json">([\s\S]*?"@type": "CollectionPage"[\s\S]*?)<\/script>/);
    assert(schemaMatch, group.code + ': CollectionPage JSON-LD missing');
    const collection = JSON.parse(schemaMatch[1]);
    assert.strictEqual(collection.mainEntity.numberOfItems, 4, group.code + ': ItemList count differs from CSV');
    for (const row of rows) {
      const model = String(row.name).match(/П[12][ХГ]-\d+/);
      assert(model && group.models.includes(model[0]), group.code + ': unexpected model name for ' + row.id);
      const entry = productUrlRegistry.products[group.id] && productUrlRegistry.products[group.id][row.id];
      assert(entry && entry.path, group.code + ': URL registry entry missing for ' + row.id);
      const rowMatch = page.match(new RegExp('<tr id="item-' + row.id + '">[\\s\\S]*?<\\/tr>'));
      assert(rowMatch, group.code + ': catalog row missing for ' + row.id);
      assert(rowMatch[0].includes('href="' + entry.path + '"'), group.code + ': product link missing for ' + row.id);
      assert(rowMatch[0].includes('data-price="' + Number(row.price) + '"'), group.code + ': cart price differs from CSV for ' + row.id);
      assert(rowMatch[0].includes('data-item-id="' + row.id + '"'), group.code + ': cart SKU differs from CSV for ' + row.id);
      assert(rowMatch[0].includes('<td>' + Number(row.width_mm) + '</td><td>' + Number(row.height) + '</td><td>' + Number(row.length_mm) + '</td>'), group.code + ': catalog dimensions differ from CSV for ' + row.id);
      const displayed = rowMatch[0].match(/<td(?:\s[^>]*)?>([^<]+) руб\.<\/td>/);
      assert(displayed && displayed[1].replace(/[^\d]/g, '') === String(Number(row.price)), group.code + ': displayed price differs from CSV for ' + row.id);
    const productPath = path.join(root, entry.path.replace(/^[/]+/, ''));
      assert(fs.existsSync(productPath), group.code + ': product page missing for ' + row.id);
      assert(sitemap.includes(entry.path), group.code + ': product page missing from sitemap for ' + row.id);
      const productHtml = fs.readFileSync(productPath, 'utf8');
      const product = jsonLdObjects(productHtml, entry.path).find(item => item && item['@type'] === 'Product');
      assert(product, group.code + ': Product JSON-LD missing for ' + row.id);
      assert.strictEqual(String(product.sku), row.id, group.code + ': Product SKU differs from CSV for ' + row.id);
      assert.strictEqual(Number(product.offers && product.offers.price), Number(row.price), group.code + ': Product price differs from CSV for ' + row.id);
      assert(!productHtml.includes('Цена по запросу'), group.code + ': request-only price text must not appear for ' + row.id);
      const galleryMatch = productHtml.match(/<script type="application\/json" id="product-gallery-data">([\s\S]*?)<\/script>/);
      assert(galleryMatch, group.code + ': product gallery data missing for ' + row.id);
      const gallery = JSON.parse(galleryMatch[1]);
      assert.strictEqual(gallery.length, 1, group.code + ': expected one shared view for ' + row.id);
      assert.strictEqual(gallery[0].label, 'Вид 1', group.code + ': gallery label mismatch for ' + row.id);
      assert.strictEqual(gallery[0].src, '../../' + group.image, group.code + ': gallery image path mismatch for ' + row.id);
    }
  }
  assert(!fs.existsSync(path.join(root, 'картинки/П1Г.png')) && !fs.existsSync(path.join(root, 'картинки/П2Г.png')) && !fs.existsSync(path.join(root, 'картинки/П1Г.webp')) && !fs.existsSync(path.join(root, 'картинки/П2Г.webp')), 'transition platforms: temporary source images must be moved to permanent storage');
}
function assertSeries1450PriceCellClasses() {
  const catalogs = [
    'lestnitsy-lgv-seriya-1-450-3-7-94.html',
    'ograzhdenie-osg-seriya-1-450-3-7-94.html',
    'ograzhdenie-oskh-seriya-1-450-3-7-94.html',
    'series/1-450-3-7-94/stremyanki-skh.html',
    'series/1-450-3-7-94/ograzhdeniya-olg.html',
    'series/1-450-3-7-94/ograzhdeniya-olh.html',
    'series/1-450-3-7-94/ograzhdeniya-oskh.html',
    'series/1-450-3-7-94/ograzhdeniya-opbg.html',
    'series/1-450-3-7-94/ograzhdeniya-optg.html',
    'series/1-450-3-7-94/ograzhdeniya-opbh.html',
    'series/1-450-3-7-94/ograzhdeniya-opth.html',
    'series/1-450-3-7-94/svyazi.html',
    'series/1-450-3-7-94/kolonny.html',
    'series/1-450-3-7-94/ploshchadki-pgv.html',
    'series/1-450-3-7-94/ploshchadki-pgr.html',
    'series/1-450-3-7-94/ploshchadki-pgf.html',
    'series/1-450-3-7-94/ploshchadki-phv.html',
    'series/1-450-3-7-94/ploshchadki-phf.html',
    'series/1-450-3-7-94/ploshchadki-phr.html',
    'series/1-450-3-7-94/perehodnye-ploshchadki-p1.html',
    'series/1-450-3-7-94/perehodnye-ploshchadki-p2.html',
    'series/1-450-3-7-94/lestnicy-lgf.html',
    'series/1-450-3-7-94/lestnicy-lgr.html',
    'series/1-450-3-7-94/lestnicy-lxv.html',
    'series/1-450-3-7-94/lestnicy-lxf.html',
    'series/1-450-3-7-94/lestnicy-lxr.html'
  ];
  const commonCss = fs.readFileSync(path.join(root, 'css/common.css'), 'utf8');
  assert(commonCss.includes('.nomenclature-table--series-1450 td.weight-cell') &&
    commonCss.includes('font-weight: 400 !important') &&
    commonCss.includes('.nomenclature-table--series-1450 td.price-cell') &&
    commonCss.includes('font-weight: 700 !important'),
    'series 1.450: shared price/weight styles must keep mass regular and price bold blue');

  for (const file of catalogs) {
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    const rows = [...html.matchAll(/<tr id="item-[^"]+"[^>]*>([\s\S]*?)<\/tr>/g)];
    assert(rows.length > 0, file + ': generated nomenclature rows are missing');
    assert(html.includes('nomenclature-table--series-1450'), file + ': shared series 1.450 table class is missing');
    rows.forEach((match, index) => {
      assert(match[1].includes('class="weight-cell"'), file + ': row ' + (index + 1) + ' must mark the mass cell');
      assert(match[1].includes('class="price-cell"'), file + ': row ' + (index + 1) + ' must mark the price cell');
    });
  }
}
function assertSeries1450ColumnsCatalog() {
  const file = 'series/1-450-3-7-94/kolonny.html';
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  const sitemap = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
  assert(html.includes('name="robots" content="index, follow"'), 'columns: verified catalog must be indexable');
  assert(sitemap.includes('/' + file), 'columns: verified catalog must be in sitemap');
  assert.strictEqual((html.match(/<tr id="item-KG-\d+">/g) || []).length, 12, 'columns: expected 12 KG rows');
  assert.strictEqual((html.match(/<tr id="item-KX-\d+">/g) || []).length, 12, 'columns: expected 12 KX rows');
  assert.strictEqual((html.match(/id="nomenclature-container"/g) || []).length, 1, 'columns: KG and KX must share one nomenclature table');
  assert(html.includes('data-kolonny-filter="all"') && html.includes('data-kolonny-filter="KG"') && html.includes('data-kolonny-filter="KX"'), 'columns: All/KG/KX filter buttons are missing');
  assert(html.indexOf('id="item-KG-12"') < html.indexOf('id="item-KX-12"'), 'columns: KG rows must precede KX rows');
  assert(html.includes('content="https://stremyanki-dlya-kolodcev.ru/images/kolonny/foto-1.webp"'), 'columns: Open Graph must use the optimized WebP photo');
  assert(html.includes('<source id="mainSource" srcset="images/kolonny/foto-1.webp" type="image/webp">'), 'columns: main image must use WebP with PNG fallback');
  assert(html.includes('src="images/kolonny/foto-1.png"'), 'columns: transparent PNG fallback is missing');
  for (const image of ['foto-1.png', 'foto-1.webp', 'foto-card.webp', 'foto-search.webp']) {
    assert(fs.existsSync(path.join(root, 'images/kolonny', image)), 'columns: required image derivative is missing: ' + image);
  }
  assert(!fs.existsSync(path.join(root, 'images/kolonny/manifest.csv')), 'columns: obsolete source manifest must remain removed');
  const productGroups = [
    { prefix: 'KG', family: 'КГ', csv: 'data/kolonny-kg-products-seriya-1-450-3-7-94.csv' },
    { prefix: 'KX', family: 'КХ', csv: 'data/kolonny-kx-products-seriya-1-450-3-7-94.csv' }
  ];
  const links = [];
  for (const group of productGroups) {
    const rows = readCsv(group.csv);
    assert.strictEqual(rows.length, 12, group.family + ': expected 12 CSV rows');
    for (const row of rows) {
      const productPath = '/products/kolonny-seriya-1-450-3-7-94/kolonna-' + group.prefix.toLowerCase() + '-' + row.height / 100 + '.html';
      assert(html.includes('href="' + productPath + '"'), group.family + ': catalog link missing for ' + row.id);
      links.push(productPath);
      const absolute = path.join(root, productPath.slice(1));
      assert(fs.existsSync(absolute), group.family + ': generated product page missing for ' + row.id);
      assert(sitemap.includes(productPath), group.family + ': product page missing from sitemap for ' + row.id);
      const productHtml = fs.readFileSync(absolute, 'utf8');
      assert(!/name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(productHtml), group.family + ': verified product page must be indexable for ' + row.id);
      const images = String(row.images || '').split(';').map(value => value.trim()).filter(Boolean);
      assert.strictEqual(images.length, 2, group.family + ': each product must have photo and drawing for ' + row.id);
      assert.strictEqual(row.image, 'images/kolonny/foto-card.webp', group.family + ': table must use optimized card thumbnail for ' + row.id);
      assert.strictEqual(images[0], 'images/kolonny/foto-1.webp', group.family + ': product gallery must use the common WebP photo for ' + row.id);
      for (const image of images) {
        assert(fs.existsSync(path.join(root, image)), group.family + ': missing image ' + image);
        assert(productHtml.includes('../../' + image), group.family + ': gallery image missing from product page ' + image);
      }
      assert(productHtml.includes('data-price="' + Number(row.price) + '"'), group.family + ': final price missing for ' + row.id);
    }
  }
  assert.strictEqual(new Set(links).size, 24, 'columns: product links must be unique');
}

// Keep the stand catalog and product pages noindex until approved AWСтрой visuals are available.
function assertSeries1450StandPages() {
  const csvFile = 'data/stoiki-products-seriya-1-450-3-7-94.csv';
  const pagePath = 'series/1-450-3-7-94/stoiki.html';
  const groupId = 'stoiki-seriya-1-450-3-7-94';
  const rows = readCsv(csvFile);
  const page = fs.readFileSync(path.join(root, pagePath), 'utf8');
  const sitemap = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
  const seriesHome = fs.readFileSync(path.join(root, 'seriya-1-450-3-7-94.html'), 'utf8');
  const group = JSON.parse(fs.readFileSync(path.join(root, 'data/product-groups/' + groupId + '.json'), 'utf8'));
  const expectedIds = ['STX-22', 'STLX-22', 'STG-22', 'STLG-22'];
  assert.strictEqual(rows.length, 4, 'stands: expected four unique executions');
  assert.deepStrictEqual(rows.map(row => row.id), expectedIds, 'stands: model order or IDs changed');
  assert(page.includes('name="robots" content="index, follow"'), 'stands category must be indexable');
  assert(sitemap.includes('/' + pagePath), 'stands category must be in sitemap');
  assert.strictEqual((page.match(/<tr id="item-(?:STX|STLX|STG|STLG)-22">/g) || []).length, 4, 'stands: catalog table must contain four rows');
  assert(page.includes('Номенклатура стоек — 4 исполнения'), 'stands: catalog heading must show four executions');
  assert(page.includes('Высота Hс, мм') && page.includes('Исполнение') && page.includes('Вариант'), 'stands: catalog dimensions are incomplete');
  assert(seriesHome.includes('СТХ-22, СТлХ-22, СТГ-22, СТлГ-22'), 'stands: series homepage must list all four executions');
  assert.strictEqual(group.indexable, true, 'stands product group must be indexable');
  assert.strictEqual(group.hideGallery, false, 'stands product pages must show the approved view and execution drawing');
  assert.deepStrictEqual(group.productIds, expectedIds, 'stands: product group IDs differ from the CSV');
  for (const row of rows) {
    const productPath = getProductPathById(row.id);
    assert(productPath, 'stands URL registry missing ' + row.id);
    const absolute = path.join(root, productPath.slice(1));
    assert(fs.existsSync(absolute), 'stand page missing: ' + row.id);
    assert(page.includes('href="' + productPath + '"'), 'stand link missing: ' + row.id);
    assert(sitemap.includes(productPath), row.id + ': indexable product page must be in sitemap');
    const html = fs.readFileSync(absolute, 'utf8');
    assert(/<meta\b[^>]*name=["']robots["'][^>]*content=["']index, follow["']/i.test(html), row.id + ': page must be indexable');
    const displayModel = row.name.match(/СТХ-22|СТлХ-22|СТГ-22|СТлГ-22/)[0];
    assert(html.includes(displayModel), row.id + ': Cyrillic model mark must be displayed');
    assert(html.includes('<td>Высота Hс</td><td>2200 мм</td>'), row.id + ': height differs from source');
    assert(html.includes('<td>Масса</td><td>' + Number(row.weight).toFixed(2).replace('.', ',') + ' кг</td>'), row.id + ': mass differs from source');
    assert(html.includes('data-price="' + Number(row.price) + '"'), row.id + ': final price missing');
    assert(!html.includes('Цена по запросу'), row.id + ': final price must be public');
    const formattedPrice = Number(row.price).toLocaleString('ru-RU');
    assert(html.includes('от ' + formattedPrice + ' ₽'), row.id + ': final price must be shown with the required "from" prefix');
    assert(!html.includes('Цена ' + formattedPrice + ' ₽'), row.id + ': stand price must not omit the "from" prefix');
    assert(/class=["']mp-gallery["']/.test(html), row.id + ': approved product gallery must be present');
    const schema = jsonLdObjects(html, productPath)[0];
    assert(schema && schema['@type'] === 'Product', row.id + ': Product JSON-LD missing');
    assert.strictEqual(schema.sku, row.id, row.id + ': Product JSON-LD SKU differs');
    assert(schema.offers && Number(schema.offers.price) === Number(row.price), row.id + ': Product JSON-LD price differs from CSV');
    assert(schema.image, row.id + ': approved stand view must be emitted in Product JSON-LD');
  }
  assert(!page.includes('Цена по запросу'), 'stands catalog must not contain quote-only price text');
  assert(!/рублей за килограмм|масса изделия\s*[×x*]\s*200|стоимость рассчитывается по массе/i.test(page), 'stands: confidential pricing method must not be public');
}


function assertTeplovyeSetiProductPages() {
  const catalog = fs.readFileSync(path.join(root, 'lestnicy-teplovyh-setej-ts.html'), 'utf8');
  const imagePaths = [
    'images/lestnicy-teplovyh-setej-ts/vid-1.webp',
    'images/lestnicy-teplovyh-setej-ts/vid-2.webp',
    'images/lestnicy-teplovyh-setej-ts/vid-3.webp',
    'images/lestnicy-teplovyh-setej-ts/foto-1.webp',
    'images/lestnicy-teplovyh-setej-ts/foto-2.webp',
    'images/lestnicy-teplovyh-setej-ts/chertezh.webp'
  ];
  for (const series of ['50', '63']) {
    const csvFile = 'data/lestnica-ts-' + series + '-products.csv';
    const rows = readCsv(csvFile);
    assert.strictEqual(rows.length, 108, csvFile + ': expected 108 source rows');
    const expectedWidthCm = series === '50' ? 50 : 63;
    const expectedWidthMm = expectedWidthCm * 10;
    for (const row of rows) {
      const slug = String(row.id).toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const relative = 'products/lestnicy-teplovyh-setej-ts/' + slug + '.html';
      const file = path.join(root, relative);
      assert(fs.existsSync(file), csvFile + ': missing generated product page for ' + row.id);
      const html = fs.readFileSync(file, 'utf8');
      assert(html.includes('<h1>' + row.name + '</h1>'), relative + ': missing product heading');
      const displayId = String(row.id).replace(/^TS-(?:50|63)-/i, 'ТС-');
      assert(html.includes('Артикул: ' + displayId), relative + ': displayed product article is not visible');
      assert(html.includes('<td>Ширина</td><td>' + expectedWidthMm + ' мм (' + expectedWidthCm + ' см)</td>'), relative + ': width differs from TS series');
      assert(html.includes('Другие размеры'), relative + ': related-size section is missing');
      assert(html.includes('ТС-50') && html.includes('50×50×5 мм'), relative + ': TS-50 execution tab is missing');
      assert(html.includes('ТС-63') && html.includes('63×63×5 мм'), relative + ': TS-63 execution tab is missing');
      assert(html.includes('Показать все размеры') && html.includes('other-sizes__extra'), relative + ': expandable related-size list is missing');
      for (const variant of ['50', '63']) {
        const variantId = 'lestnicy-teplovyh-setej-ts-' + variant;
        const panel = html.match(new RegExp('<div class="other-sizes__variant-panel"[^>]*data-variant-id="' + variantId + '"[\\s\\S]*?<\\/div>'));
        assert(panel, relative + ': missing related-size panel for TS-' + variant);
        const expectedLinks = variant === series ? 107 : 108;
        const panelStart = html.indexOf('data-variant-id="' + variantId + '"');
        const nextPanel = html.indexOf('class="other-sizes__variant-panel"', panelStart + 1);
        const panelHtml = html.slice(panelStart, nextPanel === -1 ? html.indexOf('</section>', panelStart) : nextPanel);
        assert.strictEqual((panelHtml.match(/class="other-sizes__link"/g) || []).length, expectedLinks, relative + ': incorrect TS-' + variant + ' related-size count');
      }
      assert(catalog.includes('href="' + relative + '"'), csvFile + ': catalog does not link to ' + row.id);
      for (const image of imagePaths) {
        assert(fs.existsSync(path.join(root, image)), csvFile + ': missing source image ' + image);
        assert(html.includes('../../' + image), relative + ': gallery does not use ' + image);
      }
      assert(!html.includes('Подвесная лестница Л-16 по'), relative + ': unrelated L-16 product description leaked into TS product page');
    }
  }
}

function assertNtsFeedCoverage() {
  const groups = [
    { csv: 'data/nts-62-91-111-products.csv', image: 'images/nts-62-91-111/vid-search.webp' },
    { csv: 'data/nts-62-91-111b-products.csv', image: 'images/nts-62-91-111b/vid-search.webp' }
  ];
  const feeds = [
    { file: 'google-feed.xml', idTag: 'g:id', imageTag: 'g:image_link' },
    { file: 'yandex-feed.xml', idTag: null, imageTag: 'picture' }
  ];

  for (const group of groups) {
    const rows = readCsv(group.csv).filter(row => Number(row.price) > 0);
    assert(rows.length > 0, group.csv + ': expected priced NTS products');
    assert(fs.existsSync(path.join(root, group.image)), group.csv + ': feed image is missing: ' + group.image);

    for (const feed of feeds) {
      const xml = fs.readFileSync(path.join(root, feed.file), 'utf8');
      for (const row of rows) {
        const escapedId = String(row.id);
        const present = feed.idTag
          ? xml.includes('<' + feed.idTag + '>' + escapedId + '</' + feed.idTag + '>')
          : xml.includes('<offer id="' + escapedId + '"');
        assert(present, feed.file + ': missing NTS product ' + row.id);
      }
      const expectedImageUrl = 'https://stremyanki-dlya-kolodcev.ru/' + group.image;
      assert(xml.includes(expectedImageUrl), feed.file + ': missing NTS feed image ' + expectedImageUrl);
    }
  }
  return groups.reduce((sum, group) => sum + readCsv(group.csv).filter(row => Number(row.price) > 0).length, 0);
}

function assertMetalCatalogsAndPages() {
  const groups = [
    { csv: 'data/skoby-dlya-kolodcev-products.csv', catalog: 'skoby-dlya-kolodcev.html', folder: 'products/skoby-dlya-kolodcev' },
    { csv: 'data/soedinitelnye-elementy-products.csv', catalog: 'soedinitelnye-elementy.html', folder: 'products/soedinitelnye-elementy' }
  ];
  for (const group of groups) {
    const rows = readCsv(group.csv);
    const catalog = fs.readFileSync(path.join(root, group.catalog), 'utf8');
    const ids = [...catalog.matchAll(/<tr\b[^>]*id="item-([^"]+)"/g)].map(match => match[1]);
    assert.deepStrictEqual(ids.sort(), rows.map(row => String(row.id)).sort(), group.catalog + ': visible table rows do not match CSV inventory');
    if (group.catalog === 'soedinitelnye-elementy.html') {
      assert(!/<tr\b[^>]*id="item-(?:GS|MN|SK)-/i.test(catalog), 'connector catalog contains legacy skoba rows');
    }
    for (const row of rows) {
      const connectorBaseId = String(row.id).replace(/-902$/, '');
      const connectorNumber = Number(connectorBaseId.match(/\d+/)?.[0] || 0);
      const connectorTpr = String(row.name || '').match(/ТПР\s*(901-09-11\.84|902-09-22\.84)/iu)?.[1];
      const connectorSlug = 'soedinitelny-element-' + connectorBaseId.toLowerCase() +
        (connectorTpr === '901-09-11.84' ? '-tpr-901-09-11-84' :
          connectorTpr === '902-09-22.84' || String(row.id).endsWith('-902') ? '-tpr-902-09-22-84' : '');
      const slug = String(row.slug || (group.folder.endsWith('skoby-dlya-kolodcev')
        ? 'skoba-' + String(row.id).toLowerCase().replace(/[^a-z0-9-]/g, '-')
        : connectorSlug));
      const file = path.join(root, group.folder, slug + '.html');
      assert(fs.existsSync(file), group.csv + ': missing individual page for ' + row.id);
      const html = fs.readFileSync(file, 'utf8');
      assert(html.includes('<h1>' + row.name + '</h1>'), group.csv + ': missing product heading for ' + row.id);
      const hasStructuredSpecifications = html.includes('Характеристики изделия') || /<!-- SPECIFICATIONS_START -->[\s\S]*?<table\b[\s\S]*?<\/table>[\s\S]*?<!-- SPECIFICATIONS_END -->/.test(html);
      assert(hasStructuredSpecifications, group.csv + ': missing structured specifications for ' + row.id);
      assert(html.includes('Другие типоразмеры'), group.csv + ': missing related product navigation for ' + row.id);
      assert(html.includes('class="nav"') && html.includes('class="footer"'), group.csv + ': shared site navigation/footer missing for ' + row.id);
      const connectorImageGroup = connectorNumber >= 1 && connectorNumber <= 4
        ? 'ms-1-2-3-4' : 'ms-5-6-7-8';
      const images = group.folder === 'products/soedinitelnye-elementy'
        ? [
            'images/soedinitelnye-elementy/' + connectorImageGroup + '-card.webp',
            'images/soedinitelnye-elementy/' + connectorImageGroup + '.webp'
          ]
        : String(row.images || row.image || '').split(';').map(value => value.trim()).filter(value => value && !value.endsWith('default-product.svg'));
      for (const image of images) {
        assert(fs.existsSync(path.join(root, image)), group.csv + '/' + row.id + ': missing product image ' + image);
        assert(html.includes('../../' + image), group.csv + '/' + row.id + ': product image not used on detail page ' + image);
      }
    }
  }
  const priceList = fs.readFileSync(path.join(root, 'price-list.html'), 'utf8');
  assert(priceList.includes('<div id="nomenclature-skoby">') && priceList.includes('<div id="nomenclature-ms">'), 'price-list must include skoba and MS sections');
  for (const group of groups) {
    const rows = readCsv(group.csv);
    for (const row of rows) {
      assert(priceList.includes('id="item-' + row.id + '"'), 'price-list is missing ' + row.id);
    }
  }
  const connectorCatalog = fs.readFileSync(path.join(root, 'soedinitelnye-elementy.html'), 'utf8');
  assert(connectorCatalog.includes('<th>Ширина, см</th><th>Высота, см</th>'), 'connector catalog must show width/height headings');
  const skobyCatalog = fs.readFileSync(path.join(root, 'skoby-dlya-kolodcev.html'), 'utf8');
  assert(skobyCatalog.includes('<th>Габарит 1, см</th><th>Габарит 2, см</th>'), 'skoby catalog must use neutral dimension headings for mixed product shapes');
  assert(skobyCatalog.includes('images/skoby-dlya-kolodcev/skoba-mn1-omega/vid-1.webp'), 'skoby catalog must use the full-resolution representative product image');
}
function assertSeries1450OSGCatalog() {
  const csvFile = 'data/osg-products.csv';
  const groupId = 'ograzhdenie-osg-seriya-14503-794';
  const rows = readCsv(csvFile);
  const group = JSON.parse(fs.readFileSync(path.join(root, 'data/product-groups/' + groupId + '.json'), 'utf8'));
  const catalog = fs.readFileSync(path.join(root, 'ograzhdenie-osg-seriya-1-450-3-7-94.html'), 'utf8');
  const seriesCatalog = fs.readFileSync(path.join(root, 'series/1-450-3-7-94/ograzhdeniya.html'), 'utf8');
  const seriesLanding = fs.readFileSync(path.join(root, 'seriya-1-450-3-7-94.html'), 'utf8');
  const homepage = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

  assert.strictEqual(rows.length, 8, 'ОСГ: expected eight product sizes');
  assert.strictEqual(group.schemaImageFromMainImage, true, 'ОСГ: Product JSON-LD image must follow the CSV main image');
  assert(!Array.isArray(group.gallery), 'ОСГ: gallery must be driven by CSV images, not a group-specific JSON override');
  for (const asset of ['vid-1.png', 'vid-1.webp', 'vid-card.webp', 'vid-search.webp', 'album.png', 'album.webp']) {
    assert(fs.existsSync(path.join(root, 'images/ograzhdenie-osg', asset)), 'ОСГ image asset missing: ' + asset);
  }
  assert(fs.existsSync(path.join(root, 'images/ograzhdenie-oskh/chertezh-1.webp')), 'ОСХ original drawing asset is missing');
  assert(catalog.includes('images/ograzhdenie-osg/vid-1.webp'), 'ОСГ: full-resolution main view is missing');
  assert.strictEqual((catalog.match(/class="product-thumb-cell"><img src="images[/]ograzhdenie-osg[/]vid-card[.]webp/g) || []).length, 8, 'ОСГ: all eight table thumbnails must use vid-card.webp');
  assert(seriesCatalog.includes('/images/ograzhdenie-osg/vid-card.webp'), 'ОСГ: series category cards must use the card thumbnail');
  assert(seriesLanding.includes('/images/ograzhdenie-osg/vid-card.webp'), 'ОСГ: series landing card must use the card thumbnail');
  assert(homepage.includes('src="images/ograzhdenie-osg/vid-card.webp"'), 'ОСГ: homepage card must use the card thumbnail');

  for (const row of rows) {
    assert.strictEqual(row.image, 'images/ograzhdenie-osg/vid-card.webp', 'ОСГ card image must use vid-card.webp for ' + row.id);
    assert.strictEqual(row.images, 'images/ograzhdenie-osg/vid-1.webp;images/ograzhdenie-osg/album.webp', 'ОСГ gallery must use the full view and the existing album for ' + row.id);
    const entry = productUrlRegistry.products[groupId] && productUrlRegistry.products[groupId][row.id];
    assert(entry && entry.path, 'ОСГ URL registry entry missing for ' + row.id);
    const productPath = path.join(root, entry.path.replace(/^[/]+/, ''));
    assert(fs.existsSync(productPath), 'ОСГ product page missing for ' + row.id);
    const productHtml = fs.readFileSync(productPath, 'utf8');
    const product = jsonLdObjects(productHtml, entry.path).find(item => item && item['@type'] === 'Product');
    assert(product, 'ОСГ Product JSON-LD missing for ' + row.id);
    assert.strictEqual(String(product.sku), row.id, 'ОСГ Product SKU differs from CSV for ' + row.id);
    assert.strictEqual(product.image, SITE_URL + '/images/ograzhdenie-osg/vid-1.webp', 'ОСГ Product JSON-LD must use the full-resolution main view for ' + row.id);
    assert(productHtml.includes('../../images/ograzhdenie-osg/vid-1.webp'), 'ОСГ full-resolution view missing for ' + row.id);
    assert(productHtml.includes('../../images/ograzhdenie-osg/album.webp'), 'ОСГ drawing album missing for ' + row.id);
  }
}

function assertSeries1450OSKHCatalog() {
  const csvFile = 'data/oskh-products.csv';
  const pagePath = 'series/1-450-3-7-94/ograzhdeniya-oskh.html';
  const groupId = 'ograzhdenie-oskh-seriya-14503-794';
  const page = fs.readFileSync(path.join(root, pagePath), 'utf8');
  const rows = readCsv(csvFile);

  assert.strictEqual(rows.length, 8, 'ОСХ: expected eight product sizes');
  const group = JSON.parse(fs.readFileSync(path.join(root, 'data/product-groups/' + groupId + '.json'), 'utf8'));
  assert.strictEqual(group.schemaImageFromMainImage, true, 'ОСХ: Product JSON-LD image must follow the CSV main image');
  assert(!Array.isArray(group.gallery), 'ОСХ: gallery must be driven by CSV images, not a group-specific JSON override');
  assert.strictEqual((page.match(/class="product-thumb-cell"><img src="[/]images[/]ograzhdenie-osg[/]vid-card[.]webp/g) || []).length, 8, 'ОСХ: all eight table thumbnails must use the shared card image');

  assert(page.includes('id="nomenclature-container"'), 'ОСХ: LGV-style nomenclature container is missing');
  assert.strictEqual((page.match(/<tr id="item-OSX-/g) || []).length, 8, 'ОСХ: nomenclature table must list eight models');
  assert(page.includes('id="mainImageWrapper"') && page.includes('class="characteristics-list"'), 'ОСХ: LGV-style top information block is incomplete');
  assert(page.includes('images/ograzhdenie-osg/vid-1.webp'), 'ОСХ: approved ОСГ product photo is missing');
  assert(page.includes('images/ograzhdenie-oskh/chertezh-1.webp'), 'ОСХ: original ОСХ drawing is missing');
  assert(!page.includes('angle-filter') && !page.includes('data-oskh-filter'), 'ОСХ: unnecessary length filter must not be present');
  assert(!page.includes('data-angle-filter') && !page.includes('item-LGV-'), 'ОСХ: unrelated LGV angle filter or rows remain');
  assert(!/рублей за килограмм|масса изделия\s*[×x*]\s*200|стоимость рассчитывается по массе/i.test(page), 'ОСХ: confidential pricing method must not be public');

  for (const row of rows) {
    assert.strictEqual(row.image, 'images/ograzhdenie-osg/vid-card.webp', 'ОСХ card image must reuse the shared vid-card.webp for ' + row.id);
    assert.strictEqual(row.images, 'images/ograzhdenie-osg/vid-1.webp;images/ograzhdenie-oskh/chertezh-1.webp', 'ОСХ gallery must use the shared full view and the group drawing for ' + row.id);
    const entry = productUrlRegistry.products[groupId] && productUrlRegistry.products[groupId][row.id];
    assert(entry && entry.path, 'ОСХ URL registry entry missing for ' + row.id);
    assert(page.includes('href="' + entry.path + '"'), 'ОСХ group table link missing for ' + row.id);
    const productPath = path.join(root, entry.path.replace(/^[/]+/, ''));
    assert(fs.existsSync(productPath), 'ОСХ product page missing for ' + row.id);
    const productHtml = fs.readFileSync(productPath, 'utf8');
    const product = jsonLdObjects(productHtml, entry.path).find(item => item && item['@type'] === 'Product');
    assert(product, 'ОСХ Product JSON-LD missing for ' + row.id);
    assert.strictEqual(String(product.sku), row.id, 'ОСХ Product SKU differs from CSV for ' + row.id);
    assert(productHtml.includes('../../images/ograzhdenie-osg/vid-1.webp'), 'ОСХ product photo missing for ' + row.id);
    assert(productHtml.includes('../../images/ograzhdenie-oskh/chertezh-1.webp'), 'ОСХ original drawing missing for ' + row.id);
    assert(!productHtml.includes('Оригинальные типовые чертежи ОСХ') && !productHtml.includes('series-drawings'), 'ОСХ: extra series drawing section must not be present for ' + row.id);
  }
}

function assertSeries1450OPBGCatalog() {
  const csvFile = 'data/opbg-products.csv';
  const pagePath = 'series/1-450-3-7-94/ograzhdeniya-opbg.html';
  const groupId = 'ograzhdenie-opbg-seriya-14503-794';
  const page = fs.readFileSync(path.join(root, pagePath), 'utf8');
  const rows = readCsv(csvFile);

  assert.strictEqual(rows.length, 24, 'ОПБГ: expected 24 product executions');
  assert(page.includes('id="nomenclature-container"'), 'ОПБГ: LGV-style nomenclature container is missing');
  assert.strictEqual((page.match(/<tr id="item-OPBG-/g) || []).length, 24, 'ОПБГ: nomenclature table must list 24 models');
  assert(page.includes('id="mainImageWrapper"') && page.includes('class="characteristics-list"'), 'ОПБГ: LGV-style top information block is incomplete');
  assert(page.includes('/images/ograzhdeniya-ploshchadok/vid-1.webp') && page.includes('/images/ograzhdeniya-ploshchadok/vid-2.webp'), 'ОПБГ: both shared views are required');
  assert(page.includes('images/ograzhdenie-opbg/chertezh-10.webp') && page.includes('images/ograzhdenie-opbg/chertezh-12.webp'), 'ОПБГ: both original AWStroy drawings are required');
  assert(!page.includes('angle-filter') && !page.includes('data-angle-filter'), 'ОПБГ: unrelated filters must not be present');
  assert(!/рублей за килограмм|масса изделия\s*[×x*]\s*200|стоимость рассчитывается по массе/i.test(page), 'ОПБГ: confidential pricing method must not be public');

  for (const row of rows) {
    const entry = productUrlRegistry.products[groupId] && productUrlRegistry.products[groupId][row.id];
    assert(entry && entry.path, 'ОПБГ URL registry entry missing for ' + row.id);
    assert(page.includes('href="' + entry.path + '"'), 'ОПБГ group table link missing for ' + row.id);
    const productPath = path.join(root, entry.path.replace(/^[/]+/, ''));
    assert(fs.existsSync(productPath), 'ОПБГ product page missing for ' + row.id);
    const productHtml = fs.readFileSync(productPath, 'utf8');
    const product = jsonLdObjects(productHtml, entry.path).find(item => item && item['@type'] === 'Product');
    assert(product, 'ОПБГ Product JSON-LD missing for ' + row.id);
    assert.strictEqual(String(product.sku), row.id, 'ОПБГ Product SKU differs from CSV for ' + row.id);
    assert.strictEqual(Number(product.offers && product.offers.price), Number(row.price), 'ОПБГ Product JSON-LD price differs from CSV for ' + row.id);
    const drawing = String(row.id).startsWith('OPBG-10-') ? '../../images/ograzhdenie-opbg/chertezh-10.webp' : '../../images/ograzhdenie-opbg/chertezh-12.webp';
    assert(productHtml.includes('../../images/ograzhdeniya-ploshchadok/vid-1.webp') && productHtml.includes('../../images/ograzhdeniya-ploshchadok/vid-2.webp'), 'ОПБГ both shared views missing for ' + row.id);
    assert(productHtml.includes(drawing), 'ОПБГ correct original drawing missing for ' + row.id);
    assert(String(row.images || '').split(';').filter(Boolean).length === 3, 'ОПБГ must use two views and one drawing for ' + row.id);
    assert(!/рублей за килограмм|масса изделия\s*[×x*]\s*200|стоимость рассчитывается по массе/i.test(productHtml), 'ОПБГ: confidential pricing method must not be public for ' + row.id);
  }
}

function assertSeries1450OPBHCatalog() {
  const csvFile = 'data/opbh-products.csv';
  const pagePath = 'series/1-450-3-7-94/ograzhdeniya-opbh.html';
  const groupId = 'ograzhdenie-opbh-seriya-14503-794';
  const page = fs.readFileSync(path.join(root, pagePath), 'utf8');
  const rows = readCsv(csvFile);

  assert.strictEqual(rows.length, 24, 'ОПБХ: expected 24 product executions');
  assert(page.includes('id="nomenclature-container"'), 'ОПБХ: LGV-style nomenclature container is missing');
  assert.strictEqual((page.match(/<tr id="item-OPBH-/g) || []).length, 24, 'ОПБХ: nomenclature table must list 24 models');
  assert(page.includes('id="mainImageWrapper"') && page.includes('class="characteristics-list"'), 'ОПБХ: LGV-style top information block is incomplete');
  assert(page.includes('/images/ograzhdeniya-ploshchadok/vid-1.webp') && page.includes('/images/ograzhdeniya-ploshchadok/vid-2.webp'), 'ОПБХ: both shared views are required');
  assert(page.includes('images/ograzhdenie-opbh/chertezh-10.webp') && page.includes('images/ograzhdenie-opbh/chertezh-12.webp'), 'ОПБХ: both original AWStroy drawings are required');
  assert(!page.includes('angle-filter') && !page.includes('data-angle-filter'), 'ОПБХ: unrelated filters must not be present');
  assert(!/рублей за килограмм|масса изделия\s*[×x*]\s*200|стоимость рассчитывается по массе/i.test(page), 'ОПБХ: confidential pricing method must not be public');

  for (const row of rows) {
    const entry = productUrlRegistry.products[groupId] && productUrlRegistry.products[groupId][row.id];
    assert(entry && entry.path, 'ОПБХ URL registry entry missing for ' + row.id);
    assert(page.includes('href="' + entry.path + '"'), 'ОПБХ group table link missing for ' + row.id);
    const productPath = path.join(root, entry.path.replace(/^[/]+/, ''));
    assert(fs.existsSync(productPath), 'ОПБХ product page missing for ' + row.id);
    const productHtml = fs.readFileSync(productPath, 'utf8');
    const product = jsonLdObjects(productHtml, entry.path).find(item => item && item['@type'] === 'Product');
    assert(product, 'ОПБХ Product JSON-LD missing for ' + row.id);
    assert.strictEqual(String(product.sku), row.id, 'ОПБХ Product SKU differs from CSV for ' + row.id);
    assert.strictEqual(Number(product.offers && product.offers.price), Number(row.price), 'ОПБХ Product JSON-LD price differs from CSV for ' + row.id);
    const drawing = String(row.id).startsWith('OPBH-10-') ? '../../images/ograzhdenie-opbh/chertezh-10.webp' : '../../images/ograzhdenie-opbh/chertezh-12.webp';
    assert(productHtml.includes('../../images/ograzhdeniya-ploshchadok/vid-1.webp') && productHtml.includes('../../images/ograzhdeniya-ploshchadok/vid-2.webp'), 'ОПБХ both shared views missing for ' + row.id);
    assert(productHtml.includes(drawing), 'ОПБХ correct original drawing missing for ' + row.id);
    assert(String(row.images || '').split(';').filter(Boolean).length === 3, 'ОПБХ must use two views and one drawing for ' + row.id);
    assert(productHtml.includes('<td>Высота H</td><td>' + row.height_mm + ' мм</td>'), 'ОПБХ height differs from CSV for ' + row.id);
    assert(productHtml.includes('<td>Длина L</td><td>' + (Number(row.length) * 10) + ' мм</td>'), 'ОПБХ length differs from CSV for ' + row.id);
    assert(!/рублей за килограмм|масса изделия\s*[×x*]\s*200|стоимость рассчитывается по массе/i.test(productHtml), 'ОПБХ: confidential pricing method must not be public for ' + row.id);
  }
}


function assertPlatformRailingSharedViews() {
  const imageDir = 'images/ograzhdeniya-ploshchadok';
  for (const file of ['vid-1.png', 'vid-2.png', 'vid-1.webp', 'vid-2.webp', 'vid-1-card.webp', 'vid-2-card.webp']) {
    assert(fs.existsSync(path.join(root, imageDir, file)), 'Ограждения площадок: missing shared image ' + file);
  }
  const seriesPage = fs.readFileSync(path.join(root, 'seriya-1-450-3-7-94.html'), 'utf8');
  const expectedCards = [
    ['ograzhdeniya-opbg.html', 'vid-1-card.webp'],
    ['ograzhdeniya-opbh.html', 'vid-1-card.webp'],
    ['ograzhdeniya-optg.html', 'vid-2-card.webp'],
    ['ograzhdeniya-opth.html', 'vid-2-card.webp']
  ];
  for (const [slug, thumbnail] of expectedCards) {
    const start = seriesPage.indexOf('href="/series/1-450-3-7-94/' + slug + '"');
    const end = seriesPage.indexOf('</a>', start);
    assert(start >= 0 && end > start, 'Missing series category card for ' + slug);
    const card = seriesPage.slice(start, end);
    assert(card.includes('/images/ograzhdeniya-ploshchadok/' + thumbnail), slug + ': wrong shared category thumbnail');
  }
  assert(seriesPage.includes('/images/ograzhdeniya-ploshchadok/vid-1-card.webp'), 'ОПБГ/ОПБХ series cards must share view 1 thumbnail');
  assert(seriesPage.includes('/images/ograzhdeniya-ploshchadok/vid-2-card.webp'), 'ОПТГ/ОПТХ series cards must share view 2 thumbnail');
  const pages = [
    ['ОПБГ', 'series/1-450-3-7-94/ograzhdeniya-opbg.html', 1],
    ['ОПБХ', 'series/1-450-3-7-94/ograzhdeniya-opbh.html', 1],
    ['ОПТГ', 'series/1-450-3-7-94/ograzhdeniya-optg.html', 2],
    ['ОПТХ', 'series/1-450-3-7-94/ograzhdeniya-opth.html', 2]
  ];
  for (const [label, file, initialView] of pages) {
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    assert(html.includes('/images/ograzhdeniya-ploshchadok/vid-1.webp') && html.includes('/images/ograzhdeniya-ploshchadok/vid-2.webp'), label + ': both views must be present in the catalog gallery');
    assert(!/images\/ograzhdenie-opb[gth]\/vid-1\.webp|images\/ograzhdenie-opth\/vid-1\.webp/.test(html), label + ': legacy product photos must not remain in the catalog page');
    assert(html.includes('Вид 1') && html.includes('Вид 2'), label + ': both view controls must be present');
    assert(html.includes('/images/ograzhdeniya-ploshchadok/vid-' + initialView + '.webp'), label + ': catalog must open on its assigned shared view');
  }
  for (const oldFile of [
    'images/ograzhdenie-opbg/vid-1.webp',
    'images/ograzhdenie-opbh/vid-1.webp',
    'images/ograzhdenie-opth/vid-1.webp'
  ]) assert(!fs.existsSync(path.join(root, oldFile)), 'Old duplicate platform photo must be removed: ' + oldFile);
  for (const oldSourcePhoto of [
    'awstroy-platform-railings/assets/OPTG-ograzhdenie-ploshchadki-optg-12-7-seriya-1-450-3-7-94-01-9cb12c054ac9.jpg',
    'awstroy-platform-railings/assets/OPTG-ograzhdenie-ploshchadki-optg-12-7-seriya-1-450-3-7-94-02-4d52fa450bdb.jpg',
    'awstroy-platform-railings/assets/OPTH-ograzhdenie-ploshchadki-opth-10-7-seriya-1-450-3-7-94-01-c9fd1f92bb52.jpg',
    'awstroy-platform-railings/assets/OPTH-ograzhdenie-ploshchadki-opth-10-7-seriya-1-450-3-7-94-02-951138c74207.jpg'
  ]) assert(!fs.existsSync(path.join(root, oldSourcePhoto)), 'Obsolete AWStroy photo source must be removed: ' + oldSourcePhoto);
  for (const manifest of [
    'images/ograzhdenie-opbg/manifest.csv',
    'images/ograzhdenie-opbh/manifest.csv',
    'images/ograzhdenie-optg/manifest.csv',
    'images/ograzhdenie-opth/manifest.csv',
    'awstroy-platform-railings/manifest.csv'
  ]) assert(!fs.existsSync(path.join(root, manifest)), 'Obsolete platform image manifest must be removed: ' + manifest);
}

assertRobotsPolicy();
assertLlmsProductLinks();
const ntsFeedProducts = assertNtsFeedCoverage();
const sitemapCount = assertSitemap();
const productCount = assertCsvProducts();
assertTeplovyeSetiProductPages();
assertMetalCatalogsAndPages();
assertSeries1450LadderCatalog();
assertSeries1450ColdFormedStairCatalog();
assertSeries1450OSGCatalog();
assertSeries1450OSKHCatalog();
assertSeries1450OPBGCatalog();
assertSeries1450OPBHCatalog();
assertSeries1450OPTGCatalog();
assertSeries1450OPTHCatalog();
assertPlatformRailingSharedViews();
assertSeries1450PlatformCatalog();
assertSeries1450AdditionalNoindexCatalogs();
assertSeries1450ColumnsCatalog();



assertSeries1450StandPages();

function assertProductImageViewerSources() {
  const home = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const gallerySources = [...home.matchAll(/data-vid-1=["']([^"']+)["']/g)].map(match => match[1]);
  assert(gallerySources.length > 0, 'index.html: no product image gallery sources found');
  for (const source of gallerySources) {
    if (source === 'images/default-product.svg') continue;
    assert(!/vid-(?:card|mini)\.webp$/i.test(source), 'index.html: lightbox uses a thumbnail instead of a full-size image: ' + source);
    assert(fs.existsSync(path.join(root, source)), 'index.html: full-size gallery image is missing: ' + source);
  }

  const tprTemplate = fs.readFileSync(path.join(root, 'templates/stremyanki-tpr-901-09-11-84.html'), 'utf8');
  assert(tprTemplate.includes('const currentIndex = imgSources.findIndex'), 'TPR lightbox must open the currently selected product image');
  assert(tprTemplate.includes('currentIndex >= 0 ? currentIndex'), 'TPR lightbox must prefer the selected image over the default first slide');
  const tpr902Template = fs.readFileSync(path.join(root, 'templates/stremyanki-tpr-902-09-22-84.html'), 'utf8');
  assert(tpr902Template.includes('const currentIndex = imgSources.findIndex'), 'TPR 902 lightbox must open the currently selected product image');
  assert(tpr902Template.includes('currentIndex >= 0 ? currentIndex'), 'TPR 902 lightbox must prefer the selected image over the default first slide');

  const viewer = fs.readFileSync(path.join(root, 'js/product-lightbox.js'), 'utf8');
  assert(viewer.includes('function fullSizeSource'), 'shared product viewer must resolve full-size image sources');
  assert(viewer.includes('function galleryEntries'), 'shared product viewer must build a gallery for the selected product');
  assert(!viewer.includes('document.querySelectorAll(IMAGE_SELECTOR)'), 'shared product viewer must not combine images from the whole document');
  assert(!viewer.includes('.product-thumb-cell img'), 'table thumbnails must not open as full-size product photos');

  const catalogViewers = [
    { name: 'ОЛГ', page: 'series/1-450-3-7-94/ograzhdeniya-olg.html', view: 'olg-view', images: [
      'olg-view.webp', 'olg-45-drawing-a.webp', 'olg-60-drawing-a.webp'
    ]},
    { name: 'ОЛХ', page: 'series/1-450-3-7-94/ograzhdeniya-olh.html', view: 'olh-view', images: [
      'olh-view.webp', 'olh-45-drawing-a.webp', 'olh-60-drawing-a.webp'
    ]}
  ];
  for (const catalog of catalogViewers) {
    const html = fs.readFileSync(path.join(root, catalog.page), 'utf8');
    for (const id of ['productModal', 'mainImageWrapper', 'galleryContainer', 'modalNav']) {
      assert(html.includes('id="' + id + '"'), catalog.name + ' catalog must render the LGV-style image viewer element ' + id);
    }
    const actualGallery = [...html.matchAll(/<div class="gallery-item"><img src="\/images\/ograzhdeniya-lestnic\/([^"]+)"/g)]
      .map(match => match[1]);
    assert.deepStrictEqual(actualGallery, catalog.images, catalog.name + ' catalog gallery must contain only the approved images in order');
    assert(/<img id="mainImage" src="\/images\/ograzhdeniya-lestnic\//.test(html), catalog.name + ' main gallery image must use a site-root URL');
    assert(html.includes('<source id="mainSource" srcset="/images/ograzhdeniya-lestnic/' + catalog.view + '.webp" type="image/webp">'), catalog.name + ' main image must prefer WebP');
    assert(html.includes('src="/images/ograzhdeniya-lestnic/' + catalog.view + '.png"'), catalog.name + ' main image must retain the PNG fallback');
    assert(!/changeImage\('images\//.test(html), catalog.name + ' image toggle must not use a page-relative image URL');
    for (const image of catalog.images) {
      const imagePath = 'images/ograzhdeniya-lestnic/' + image;
      assert(fs.existsSync(path.join(root, imagePath)), catalog.name + ' gallery image must exist: ' + imagePath);
    }
  }

  // Every generated OLG/OLH product page must use the current group gallery and
  // resolve its image URLs from the nested /products/<group>/ directory.
  const olg60Rows = readCsv('data/olg60-products.csv');
  assert.strictEqual(olg60Rows.length, 12, 'ОЛГ 60° catalog must contain 12 products');
  olg60Rows.forEach(row => {
    assert.strictEqual(row.image, 'images/ograzhdeniya-lestnic/olg-view-card.webp', row.id + ': OLG 60° table thumbnail must use the optimized general view');
  });
  const olg60Group = JSON.parse(fs.readFileSync(path.join(root, 'data/product-groups/ograzhdenie-olg60-seriya-14503-794.json'), 'utf8'));
  assert.strictEqual(olg60Group.schemaImage, 'images/ograzhdeniya-lestnic/olg-view.webp', 'OLG 60° Product schema image must use the general view');
  assert.deepStrictEqual(olg60Group.gallery.map(item => item.label), ['Вид 1', 'Чертёж ОЛГ 60°'], 'OLG 60° product gallery must show the general view before its drawing');
  assert.deepStrictEqual(olg60Group.gallery.map(item => item.webp), [
    'images/ograzhdeniya-lestnic/olg-view.webp',
    'images/ograzhdeniya-lestnic/olg-60-drawing-a.webp'
  ], 'OLG 60° product gallery must use the general view and the 60-degree drawing');

  const catalogImageExpectations = [
    ['data/olg45-products.csv', 'images/ograzhdeniya-lestnic/olg-view-card.webp'],
    ['data/olg60-products.csv', 'images/ograzhdeniya-lestnic/olg-view-card.webp'],
    ['data/olh45-products.csv', 'images/ograzhdeniya-lestnic/olh-view-card.webp'],
    ['data/olh60-products.csv', 'images/ograzhdeniya-lestnic/olh-view-card.webp']
  ];
  for (const [csvPath, expectedImage] of catalogImageExpectations) {
    const rows = readCsv(csvPath);
    assert.strictEqual(rows.length, 12, csvPath + ': expected 12 products');
    rows.forEach(row => assert.strictEqual(row.image, expectedImage, row.id + ': table thumbnail must use the optimized shared catalog image'));
  }
  // Все четыре оригинальных чертежа ОЛГ/ОЛХ должны иметь WebP-производные.
  for (const drawing of ['olg-45-drawing-a.webp', 'olg-60-drawing-a.webp', 'olh-45-drawing-a.webp', 'olh-60-drawing-a.webp']) {
    assert(fs.existsSync(path.join(root, 'images/ograzhdeniya-lestnic', drawing)), 'guardrails: optimized railing drawing is missing: ' + drawing);
  }

  for (const stem of ['olg-view', 'olh-view']) {
    for (const filename of [stem + '.png', stem + '.webp', stem + '-card.webp', stem + '-search.webp']) {
      assert(fs.existsSync(path.join(root, 'images/ograzhdeniya-lestnic', filename)), 'guardrails: required image derivative is missing: ' + filename);
    }
  }
  assert(!fs.existsSync(path.join(root, 'картинки/Ограждения лестниц.png')), 'guardrails: temporary source image must be moved out of картинки/');

  const imageGroups = [
    'ograzhdenie-olg45-seriya-14503-794',
    'ograzhdenie-olg60-seriya-14503-794',
    'ograzhdenie-olh45-seriya-14503-794',
    'ograzhdenie-olh60-seriya-14503-794'
  ];
  for (const groupId of imageGroups) {
    const configPath = 'data/product-groups/' + groupId + '.json';
    const group = JSON.parse(fs.readFileSync(path.join(root, configPath), 'utf8'));
    const rows = readCsv(group.csv);
    assert(Array.isArray(group.gallery) && group.gallery.length > 0, groupId + ' must define a product gallery');
    for (const row of rows) {
      const productUrl = getProductPathById(row.id);
      assert(productUrl, groupId + ': product URL registry is missing ' + row.id);
      const productPath = productUrl.replace(/^\//, '');
      const productHtml = fs.readFileSync(path.join(root, productPath), 'utf8');
      const galleryMatch = productHtml.match(/<script type="application\/json" id="product-gallery-data">([\s\S]*?)<\/script>/);
      assert(galleryMatch, productPath + ': product gallery JSON is missing');
      const gallery = JSON.parse(galleryMatch[1]);
      assert.strictEqual(gallery.length, group.gallery.length, productPath + ': generated gallery item count differs from group configuration');
      gallery.forEach((item, index) => {
        assert.strictEqual(item.label, group.gallery[index].label, productPath + ': gallery label mismatch at index ' + index);
        assert.strictEqual(item.src, '../../' + group.gallery[index].webp.replace(/^\/+/, ''), productPath + ': gallery image URL must be relative to the product page');
        const resolvedImage = path.resolve(path.dirname(path.join(root, productPath)), item.src);
        assert(fs.existsSync(resolvedImage), productPath + ': gallery image file is missing: ' + item.src);
      });
    }
  }
}
function assertSeries1450DobornyCatalog() {
  const pagePath = 'series/1-450-3-7-94/dobornye-elementy.html';
  const csvPath = 'data/dobornye-elementy-products.csv';
  const groupId = 'dobornye-elementy-seriya-1-450-3-7-94';
  const page = fs.readFileSync(path.join(root, pagePath), 'utf8');
  const rows = readCsv(csvPath);
  assert.strictEqual(rows.length, 46, 'Doborny catalog must contain 46 verified executions');
  const d2Row = rows.find(row => row.id === 'D2');
  assert(d2Row, 'Common Doborny D2 execution is missing');
  assert.strictEqual(Number(d2Row.weight), 0.3, 'Doborny D2 mass must match the original nomenclature');
  assert.strictEqual(Number(d2Row.price), 60, 'Doborny D2 final price must match its confirmed mass');
  assert(!rows.some(row => row.id === 'D2X' || row.id === 'D2G'), 'D2 must remain a single common mark without X/G suffixes');
  const v4 = rows.find(row => row.id === 'V-4');
  assert(v4, 'Doborny DВ-4 execution is missing');
  assert.strictEqual(Number(v4.weight), 11.9, 'Doborny DВ-4 mass must match the original KM6.1 schedule');
  assert.strictEqual(Number(v4.price), 2380, 'Doborny DВ-4 final price must match its corrected mass');
  assert(page.includes('name="robots" content="index, follow"'), 'Doborny catalog must be indexable');
  assert(page.includes('id="nomenclature-container"'), 'Doborny catalog nomenclature container is missing');
  assert(page.includes('Номенклатура доборных элементов'), 'Doborny catalog heading is missing');
  assert(page.includes('Количество позиций:</strong><span class="description">46</span>'), 'Doborny catalog count must match the CSV');
  const seriesPage = fs.readFileSync(path.join(root, 'seriya-1-450-3-7-94.html'), 'utf8');
  assert(seriesPage.includes('<p><strong>Номенклатура:</strong> 46 позиций, выпуски 1 и 2</p>'), 'Series landing card must show the current 46-position doborny catalog');
  assert(page.includes('<h1>Доборные элементы серии 1.450.3-7.94</h1>'), 'Doborny catalog H1 must identify the correct group');
  assert(page.includes('"position": 3, "name": "Доборные элементы", "item": "' + SITE_URL + '/series/1-450-3-7-94/dobornye-elementy.html"'), 'Doborny BreadcrumbList must point to the correct catalog');
  assert(!page.includes('"name": "Лестницы ЛГВ"') && !page.includes('<h1>Лестницы ЛГВ'), 'Copied LGV breadcrumb/header must not remain in doborny catalog');
  assert(!page.includes('<th>Фото</th>') && !page.includes('<div class="image-section">'), 'Doborny catalog must not display product photos');
  assert(page.includes('class="weight-cell"') && page.includes('class="price-cell"'), 'Doborny catalog must use semantic mass and price cells');
  for (const row of rows) {
    const entry = productUrlRegistry.products[groupId] && productUrlRegistry.products[groupId][row.id];
    assert(entry && entry.path, 'Doborny product URL missing for ' + row.id);
    assert(page.includes('href="' + entry.path + '"'), 'Doborny catalog link missing for ' + row.id);
    assert(page.includes('id="item-' + row.id + '"'), 'Doborny catalog row missing for ' + row.id);
    assert(page.includes('data-item-id="' + row.id + '"'), 'Doborny cart ID differs from CSV for ' + row.id);
    assert(page.includes('data-price="' + Number(row.price) + '"'), 'Doborny table price differs from CSV for ' + row.id);
    const productPath = entry.path.replace(/^\/+/, '');
    const productHtml = fs.readFileSync(path.join(root, productPath), 'utf8');
    const product = jsonLdObjects(productHtml, entry.path).find(item => item && item['@type'] === 'Product');
    assert(product, 'Doborny Product JSON-LD missing for ' + row.id);
    assert.strictEqual(String(product.sku), row.id, 'Doborny Product SKU differs from CSV for ' + row.id);
    assert.strictEqual(Number(product.offers && product.offers.price), Number(row.price), 'Doborny Product price differs from CSV for ' + row.id);
    assert(product.description.includes('масса ' + Number(row.weight).toFixed(2).replace('.', ',') + ' кг'), 'Doborny Product JSON-LD mass differs from CSV for ' + row.id);
    assert(productHtml.includes(row.description), 'Doborny confirmed parameters missing from product page for ' + row.id);
    assert(productHtml.includes('<td>Масса</td><td>' + Number(row.weight).toFixed(2).replace('.', ',') + ' кг</td>'), 'Doborny visible mass differs from CSV for ' + row.id);
    assert(!product.image && !productHtml.includes('class="mp-gallery"'), 'Doborny product pages must remain without photos for ' + row.id);
    assert(!productHtml.includes('Цена по запросу'), 'Priced dobor product must not show quote-only text for ' + row.id);
    assert(!/200\s*руб\s*\/\s*кг|масса\s*[×x*]\s*200/i.test(productHtml), 'Internal pricing method must not be public for ' + row.id);
  }
}
function assertNts6291Landing() {
  const file = 'nts-62-91.html';
  const page = fs.readFileSync(path.join(root, file), 'utf8');
  const home = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const sitemap = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
  assert(sitemap.includes(SITE_URL + '/' + file), 'NTS 62-91 landing must be in sitemap');
  assert(/<meta\b[^>]*name=["']robots["'][^>]*content=["'][^"']*index,\s*follow/i.test(page), 'NTS 62-91 landing must be indexable');
  assert(page.includes('<h1>НТС 62-91</h1>'), 'NTS 62-91 landing H1 missing');
  for (const target of ['nts-62-91-111a.html', 'nts-62-91-111b.html', 'nts-62-91-111.html']) {
    assert(page.includes('href="/' + target + '"'), 'NTS 62-91 landing missing existing catalog link: ' + target);
    assert(fs.existsSync(path.join(root, target)), 'NTS 62-91 target catalog does not exist: ' + target);
    assert(home.includes('href="' + target + '"'), 'Existing homepage NTS catalog link must be preserved: ' + target);
  }
  assert(home.includes('href="nts-62-91.html"'), 'Homepage NTS 62-91 landing card missing');
}
assertNts6291Landing();
assertSeries1450PriceCellClasses();
assertSeries1450DobornyCatalog();
assertSeries1450TransitionPlatformCatalogs();
assertProductImageViewerSources();
assert(!/<link\b[^>]*rel=["']canonical["']/i.test(fs.readFileSync(path.join(root, '404.html'), 'utf8')), '404.html must not declare a canonical URL');
console.log('SEO checks passed: ' + sitemapCount + ' sitemap URLs, ' + productCount + ' CSV-backed Product pages, ' + ntsFeedProducts + ' NTS feed products, robots policy and JSON-LD validated.');
