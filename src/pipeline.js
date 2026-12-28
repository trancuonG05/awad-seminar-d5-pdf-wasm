/**
 * Shared PDF merge + compression pipeline using MuPDF (WebAssembly).
 * The exact same module runs inside Node.js (baseline) and the browser (change),
 * ensuring the only variable between runs is WHERE execution happens.
 */

export const SAVE_OPTIONS = "compress,compress-images,garbage=4,clean";

/**
 * Merge multiple PDF byte arrays into one compressed PDF.
 * @param {typeof import("mupdf")} mupdf
 * @param {Array<Uint8Array>} pdfByteArrays
 * @param {string} [saveOptions]
 * @returns {{ outputBytes: Uint8Array, totalInputBytes: number, totalPages: number, outputBytesLength: number }}
 */
export function mergeAndCompressPdfs(mupdf, pdfByteArrays, saveOptions = SAVE_OPTIONS) {
  if (!Array.isArray(pdfByteArrays) || pdfByteArrays.length === 0) {
    throw new Error("Expected at least one PDF Uint8Array");
  }

  let totalInputBytes = 0;
  let totalPages = 0;
  const merged = new mupdf.PDFDocument();

  for (const bytes of pdfByteArrays) {
    totalInputBytes += bytes.byteLength;
    const srcDoc = new mupdf.PDFDocument(bytes);
    const pageCount = srcDoc.countPages();
    for (let i = 0; i < pageCount; i++) {
      merged.graftPage(-1, srcDoc, i);
      totalPages++;
    }
    srcDoc.destroy();
  }

  const outBuffer = merged.saveToBuffer(saveOptions);
  const outputBytes = outBuffer.asUint8Array().slice();
  outBuffer.destroy();
  merged.destroy();

  return {
    outputBytes,
    totalInputBytes,
    totalPages,
    outputBytesLength: outputBytes.byteLength,
  };
}

