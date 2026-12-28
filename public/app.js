import { mergeAndCompressPdfs, SAVE_OPTIONS } from "/pipeline.js";

const statusEl = document.getElementById("status");
const outputEl = document.getElementById("output");

function setStatus(msg) {
  if (statusEl) statusEl.textContent = msg;
}

function encodeMultiPdfPayload(arrays) {
  let totalSize = 4;
  for (const arr of arrays) totalSize += 4 + arr.byteLength;
  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);
  view.setUint32(0, arrays.length, true);
  let offset = 4;
  for (const arr of arrays) {
    view.setUint32(offset, arr.byteLength, true);
    offset += 4;
    out.set(arr, offset);
    offset += arr.byteLength;
  }
  return out;
}

async function loadFixtures() {
  const manifestRes = await fetch("/api/fixtures", { cache: "no-store" });
  if (!manifestRes.ok) {
    throw new Error("Could not load fixture manifest. Run npm run generate first.");
  }
  const manifest = await manifestRes.json();
  const arrays = [];
  for (const file of manifest.files) {
    const res = await fetch(`/data/${file.filename}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`Failed to fetch ${file.filename}`);
    arrays.push(new Uint8Array(await res.arrayBuffer()));
  }
  return { manifest, arrays };
}

function getWasmDownloadStats() {
  const entries = performance
    .getEntriesByType("resource")
    .filter((e) => e.name.includes("/mupdf/"));
  const transferBytes = entries.reduce((sum, e) => sum + (e.transferSize || 0), 0);
  const decodedBytes = entries.reduce((sum, e) => sum + (e.decodedBodySize || 0), 0);
  const encodedBytes = entries.reduce((sum, e) => sum + (e.encodedBodySize || 0), 0);
  return {
    requestCount: entries.length,
    transferBytes,
    encodedBytes,
    decodedBytes,
  };
}

/**
 * Baseline: upload all 5 raw PDFs to Node.js server; server merges and compresses with MuPDF.
 */
async function runServerBaseline(arrays) {
  const t0 = performance.now();
  const payload = encodeMultiPdfPayload(arrays);
  const encodeMs = performance.now() - t0;

  const uploadStart = performance.now();
  const res = await fetch("/api/process-server", {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: payload,
  });
  if (!res.ok) throw new Error(`Server processing failed: ${res.status}`);
  const serverResult = await res.json();
  const totalMs = performance.now() - t0;
  const uploadAndRoundTripMs = performance.now() - uploadStart;

  return {
    mode: "server",
    saveOptions: SAVE_OPTIONS,
    inputBytes: serverResult.inputBytes,
    outputBytes: serverResult.outputBytes,
    totalPages: serverResult.totalPages,
    uploadBytes: serverResult.uploadBytesReceived,
    wasmDownloadBytes: 0,
    wasmDecodedBytes: 0,
    wasmLoadMs: 0,
    processMs: serverResult.serverProcessMs,
    encodeMs: Number(encodeMs.toFixed(2)),
    uploadAndRoundTripMs: Number(uploadAndRoundTripMs.toFixed(2)),
    endToEndMs: Number(totalMs.toFixed(2)),
    serverReceiveMs: serverResult.serverReceiveMs,
  };
}

/**
 * Change: dynamically import MuPDF WebAssembly (counting bundle download cost!),
 * run identical merge+compress pipeline in browser, then upload only the final PDF.
 */
async function runClientWasmChange(arrays) {
  performance.clearResourceTimings();
  const t0 = performance.now();

  const loadStart = performance.now();
  const mod = await import("/mupdf/mupdf.js");
  const mupdf = mod.default;
  const wasmLoadMs = performance.now() - loadStart;
  const wasmStats = getWasmDownloadStats();

  const procStart = performance.now();
  const processed = mergeAndCompressPdfs(mupdf, arrays, SAVE_OPTIONS);
  const clientProcessMs = performance.now() - procStart;

  const uploadStart = performance.now();
  const res = await fetch("/api/upload-result", {
    method: "POST",
    headers: { "Content-Type": "application/pdf" },
    body: processed.outputBytes,
  });
  if (!res.ok) throw new Error(`Upload result failed: ${res.status}`);
  const serverResult = await res.json();
  const uploadAndRoundTripMs = performance.now() - uploadStart;
  const totalMs = performance.now() - t0;

  return {
    mode: "client-wasm",
    saveOptions: SAVE_OPTIONS,
    inputBytes: processed.totalInputBytes,
    outputBytes: processed.outputBytesLength,
    totalPages: processed.totalPages,
    uploadBytes: serverResult.uploadBytesReceived,
    wasmDownloadBytes: wasmStats.transferBytes || wasmStats.encodedBytes,
    wasmDecodedBytes: wasmStats.decodedBytes,
    wasmLoadMs: Number(wasmLoadMs.toFixed(2)),
    processMs: Number(clientProcessMs.toFixed(2)),
    encodeMs: 0,
    uploadAndRoundTripMs: Number(uploadAndRoundTripMs.toFixed(2)),
    endToEndMs: Number(totalMs.toFixed(2)),
    serverReceiveMs: serverResult.serverReceiveMs,
  };
}

window.__loadFixtures = loadFixtures;
window.__runMode = async (mode) => {
  const { arrays } = await loadFixtures();
  if (mode === "server") return runServerBaseline(arrays);
  if (mode === "client-wasm") return runClientWasmChange(arrays);
  throw new Error(`Unknown mode: ${mode}`);
};

async function handleClick(mode) {
  try {
    setStatus(`Running ${mode}...`);
    const result = await window.__runMode(mode);
    outputEl.textContent = JSON.stringify(result, null, 2);
    setStatus(`Done (${mode}): ${result.endToEndMs} ms, uploaded ${(result.uploadBytes / 1048576).toFixed(2)} MB`);
  } catch (err) {
    setStatus(`Error: ${err.message}`);
    outputEl.textContent = String(err.stack || err);
  }
}

document.getElementById("btn-server")?.addEventListener("click", () => handleClick("server"));
document.getElementById("btn-wasm")?.addEventListener("click", () => handleClick("client-wasm"));

