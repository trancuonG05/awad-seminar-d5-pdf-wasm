import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mupdf from "mupdf";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, "..", "data");

const FILE_COUNT = 5;
const PAGES_PER_FILE = 4;
// 840 x 840 RGB raw bitmap = 2.12 MB uncompressed per page (~8.47 MB/file, ~42.3 MB total)
const IMG_W = 840;
const IMG_H = 840;

/**
 * Create deterministic, slide/scan-like RGB image bytes (smooth gradients + geometric blocks).
 * Deterministic output ensures identical fixtures across machines without committing 40+ MB to git.
 */
function makeDeterministicRgbPixels(width, height, seed) {
  const buf = new Uint8Array(width * height * 3);
  let idx = 0;
  for (let y = 0; y < height; y++) {
    const bandY = (y >> 4) & 1;
    const gy = ((y * 255) / (height - 1)) | 0;
    for (let x = 0; x < width; x++) {
      const bandX = (x >> 4) & 1;
      const gx = ((x * 255) / (width - 1)) | 0;
      const accent = (bandX ^ bandY) ? ((seed * 19) % 40) : 0;
      buf[idx++] = Math.min(255, ((gx >> 1) + 64 + accent) | 0);
      buf[idx++] = Math.min(255, ((gy >> 1) + 48 + ((seed * 13) % 50)) | 0);
      buf[idx++] = Math.min(255, (((gx + gy) >> 2) + 80 + accent) | 0);
    }
  }
  return buf;
}

function generatePdf(fileIndex) {
  const doc = new mupdf.PDFDocument();
  const pageWidth = 595; // A4 pt
  const pageHeight = 842;

  for (let p = 0; p < PAGES_PER_FILE; p++) {
    const seed = fileIndex * 100 + p + 1;
    const pixels = makeDeterministicRgbPixels(IMG_W, IMG_H, seed);
    const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, IMG_W, IMG_H], false);
    pixmap.getPixels().set(pixels);

    // Embed raw uncompressed stream via Image + addImage, then save with no compression
    // to represent bulky unoptimized scanned/image-heavy PDFs.
    const image = new mupdf.Image(pixmap);
    const imgRef = doc.addImage(image);

    const resources = doc.newDictionary();
    const xObject = doc.newDictionary();
    xObject.put("Im0", imgRef);
    resources.put("XObject", xObject);

    const contents = `q\n${pageWidth} 0 0 ${pageWidth} 0 ${(pageHeight - pageWidth) / 2} cm\n/Im0 Do\nQ\n`;
    const pageObj = doc.addPage([0, 0, pageWidth, pageHeight], 0, resources, contents);
    doc.insertPage(-1, pageObj);

    image.destroy();
    pixmap.destroy();
  }

  // Save uncompressed so the fixture represents unoptimized ~8 MB image-heavy PDFs
  const outBuf = doc.saveToBuffer("");
  const bytes = outBuf.asUint8Array().slice();
  outBuf.destroy();
  doc.destroy();
  return bytes;
}

function main() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  let totalBytes = 0;
  const manifest = [];

  for (let i = 1; i <= FILE_COUNT; i++) {
    const filename = `sample-${i}.pdf`;
    const filepath = path.join(DATA_DIR, filename);
    const bytes = generatePdf(i);
    fs.writeFileSync(filepath, bytes);
    totalBytes += bytes.byteLength;
    manifest.push({ filename, bytes: bytes.byteLength, pages: PAGES_PER_FILE });
    console.log(`Generated ${filename}: ${(bytes.byteLength / (1024 * 1024)).toFixed(2)} MB (${PAGES_PER_FILE} pages)`);
  }

  const manifestPath = path.join(DATA_DIR, "manifest.json");
  fs.writeFileSync(manifestPath, JSON.stringify({ fileCount: FILE_COUNT, pagesPerFile: PAGES_PER_FILE, totalBytes, files: manifest }, null, 2));
  console.log(`Total fixtures size: ${(totalBytes / (1024 * 1024)).toFixed(2)} MB across ${FILE_COUNT} PDFs`);
}

main();
