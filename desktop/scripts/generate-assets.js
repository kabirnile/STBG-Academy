'use strict';

const path = require('path');
const fs = require('fs');
const Jimp = require('jimp');
const pngToIco = require('png-to-ico');

const ROOT = path.resolve(__dirname, '..', '..');
const MASTER_LOGO = path.join(ROOT, 'assets', 'stbg-logo-master.png');

const WEB_PUBLIC = path.join(ROOT, 'web', 'frontend', 'public');
const WEB_MANIFEST = path.join(WEB_PUBLIC, 'manifest');
const WEB_LMS_IMAGES = path.join(ROOT, 'web', 'lms', 'public', 'images');

const BUILD_DIR = path.join(ROOT, 'desktop', 'build');
const APPX_DIR = path.join(BUILD_DIR, 'appx');

const MATTE_BG = 0x090b10ff; // #090B10

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

async function saveResizedSquare(src, outPath, size) {
  const img = src.clone().contain(size, size, Jimp.HORIZONTAL_ALIGN_CENTER | Jimp.VERTICAL_ALIGN_MIDDLE);
  await img.writeAsync(outPath);
  console.log('WROTE', outPath, `(${size}x${size})`);
}

async function saveCenteredOnCanvas(src, outPath, width, height, logoSize) {
  const canvas = new Jimp(width, height, MATTE_BG);
  const logo = src.clone().contain(logoSize, logoSize, Jimp.HORIZONTAL_ALIGN_CENTER | Jimp.VERTICAL_ALIGN_MIDDLE);
  const x = Math.round((width - logoSize) / 2);
  const y = Math.round((height - logoSize) / 2);
  canvas.composite(logo, x, y);
  await canvas.writeAsync(outPath);
  console.log('WROTE', outPath, `(${width}x${height})`);
}

async function main() {
  if (!fs.existsSync(MASTER_LOGO)) {
    throw new Error('Master logo missing: ' + MASTER_LOGO);
  }

  [WEB_PUBLIC, WEB_MANIFEST, WEB_LMS_IMAGES, BUILD_DIR, APPX_DIR].forEach(ensureDir);

  const master = await Jimp.read(MASTER_LOGO);

  // Create clean transparent-corner circular master (preserves outer white ring & dark interior)
  const w = master.bitmap.width;
  const h = master.bitmap.height;
  const minSide = Math.min(w, h);
  const square = master.clone().cover(minSide, minSide);
  const cx = minSide / 2;
  const cy = minSide / 2;
  const outerRadius = minSide * 0.49;

  // Mask strictly outside the circular crest to transparent for crisp circular icons
  const circle = square.clone();
  circle.scan(0, 0, minSide, minSide, function (x, y, idx) {
    const dx = x + 0.5 - cx;
    const dy = y + 0.5 - cy;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist > outerRadius + 0.8) {
      this.bitmap.data[idx + 3] = 0;
    } else if (dist > outerRadius - 0.8) {
      const fade = Math.max(0, Math.min(1, (outerRadius + 0.8 - dist) / 1.6));
      this.bitmap.data[idx + 3] = Math.round(this.bitmap.data[idx + 3] * fade);
    }
  });

  // 1. Web Assets -> web/frontend/public/ AND web/lms/public/images/
  const webTargets = [WEB_PUBLIC, WEB_LMS_IMAGES];
  const ico32Tmp = path.join(ROOT, '.tmp', 'fav-32.png');
  const ico48Tmp = path.join(ROOT, '.tmp', 'fav-48.png');
  await saveResizedSquare(circle, ico32Tmp, 32);
  await saveResizedSquare(circle, ico48Tmp, 48);
  const webFavIcoBuf = await pngToIco([ico32Tmp, ico48Tmp]);

  for (const dir of webTargets) {
    await saveResizedSquare(circle, path.join(dir, 'stbg-academy-logo.png'), 512);
    await saveResizedSquare(circle, path.join(dir, 'favicon.png'), 64);
    fs.writeFileSync(path.join(dir, 'favicon.ico'), webFavIcoBuf);
    console.log('WROTE', path.join(dir, 'favicon.ico'), '(32+48)');
    await saveResizedSquare(square, path.join(dir, 'apple-touch-icon.png'), 180);
    await saveResizedSquare(circle, path.join(dir, 'pwa-192x192.png'), 192);
    await saveResizedSquare(circle, path.join(dir, 'pwa-512x512.png'), 512);
  }

  // Overwrite legacy Frappe LMS icon filenames so zero Frappe logos remain anywhere
  await saveResizedSquare(circle, path.join(WEB_LMS_IMAGES, 'lms-logo.png'), 512);
  await saveResizedSquare(square, path.join(WEB_MANIFEST, 'apple-icon-180.png'), 180);
  await saveResizedSquare(square, path.join(WEB_MANIFEST, 'manifest-icon-192.maskable.png'), 192);
  await saveResizedSquare(square, path.join(WEB_MANIFEST, 'manifest-icon-512.maskable.png'), 512);

  // 2. Desktop Assets -> desktop/build/
  await saveResizedSquare(circle, path.join(BUILD_DIR, 'icon.png'), 512);
  await saveResizedSquare(circle, path.join(BUILD_DIR, 'tray-icon.png'), 32);

  const icoSizes = [16, 32, 48, 64, 128, 256];
  const icoFiles = [];
  for (const s of icoSizes) {
    const tmp = path.join(ROOT, '.tmp', `desk-${s}.png`);
    await saveResizedSquare(circle, tmp, s);
    icoFiles.push(tmp);
  }
  const deskIcoBuf = await pngToIco(icoFiles);
  fs.writeFileSync(path.join(BUILD_DIR, 'icon.ico'), deskIcoBuf);
  console.log('WROTE', path.join(BUILD_DIR, 'icon.ico'), `(${icoSizes.join(',')})`);

  // 3. Microsoft Store Assets -> desktop/build/appx/
  await saveResizedSquare(circle, path.join(APPX_DIR, 'StoreLogo.png'), 50);
  await saveResizedSquare(circle, path.join(APPX_DIR, 'Square44x44Logo.png'), 44);
  await saveResizedSquare(circle, path.join(APPX_DIR, 'Square150x150Logo.png'), 150);
  await saveCenteredOnCanvas(circle, path.join(APPX_DIR, 'Wide310x150Logo.png'), 310, 150, 112);
  await saveCenteredOnCanvas(circle, path.join(APPX_DIR, 'SplashScreen.png'), 620, 300, 180);

  console.log('ALL BRAND ASSETS GENERATED SUCCESSFULLY.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
