Repository: https://github.com/trancuonG05/awad-seminar-d5-pdf-wasm

# D5 — Client-Side WebAssembly vs Node.js Server PDF Merge & Compression

## 1. Question
For a fixed set of 5 image-heavy PDFs (**40.398 MB** total, `42,360,660` bytes), how do **bytes uploaded (MB)** and **end-to-end processing time (ms)** change when PDF compression and merging run client-side in WebAssembly (with Wasm bundle download cost included) instead of on a local Node.js server?

## 2. Setup
- **Machine:** Windows 11 (`win32 10.0.26300 x64`), `11th Gen Intel(R) Core(TM) i5-1135G7 @ 2.40GHz` (8 logical cores), `15.68 GB` RAM.
- **Versions:** Node.js `v24.11.0`, `mupdf` `1.28.6` (Artifex official WebAssembly package, ESM), `playwright` `1.66.1`, Google Chrome `159.0.8154.113`.
- **Data:** 5 deterministic uncompressed image-heavy PDFs (`sample-1.pdf`–`sample-5.pdf`, 4 pages each, 20 pages total, 840×840 RGB bitmap per page, ~8.08 MB/file, `42,360,660` bytes total), generated on demand by `scripts/generate-fixtures.js`.
- **Network profiles:**
  - *Primary (`results/`):* CDP throttling via `Network.emulateNetworkConditions` — `20 Mbps` upload, `50 Mbps` download, `20 ms` RTT.
  - *Secondary (`results/unthrottled/`):* Unthrottled localhost (`--no-throttle`) to measure overhead when network transfer is near-free.
- **Held fixed:** Exact same 5 PDFs pre-loaded into browser memory before timing starts; exact same pipeline module (`src/pipeline.js`, `mupdf` `saveToBuffer("compress,compress-images,garbage=4,clean")`); same machine; fresh Chrome browser context per run (no HTTP cache, so cold-start Wasm download is included every run); alternating execution order (`server` then `client-wasm` on odd runs, reversed on even runs), **5 runs per mode**.

## 3. Baseline vs Change
Only the **execution location** changes:
- **Baseline (Server-side):** Browser packs the 5 raw PDFs with a 24-byte length-prefix header (`4 + 5×4` bytes; total `42,360,684` bytes, `40.398 MB`) and uploads them to `POST /api/process-server`. Node.js runs `src/pipeline.js` via `mupdf` Wasm and returns a JSON confirmation.
- **Change (Client-side Wasm):** A fresh browser context downloads the `mupdf` JS + `.wasm` bundle (served with Brotli: **`3,640,380` bytes / `3.472 MB` transferred**, `10,548,799` bytes / `10.06 MB` decoded), runs the identical `src/pipeline.js` locally, and uploads only the merged+compressed PDF (`1,080,129` bytes / `1.03 MB`) to `POST /api/upload-result`.

## 4. Results (5 runs per mode, median `[min – max]`, spread = `max − min`)

### 4.1 Primary measurement — controlled network (`20 Mbps` up / `50 Mbps` down / `20 ms` RTT)
Source: `results/summary.json`, `results/raw-runs.json`, `results/raw-runs.csv`.

| Metric | Baseline (Server) | Change (Client Wasm) | Delta (Wasm − Server) |
| :--- | :---: | :---: | :---: |
| Upload payload (MB) | `40.398 [40.398 – 40.398]` | `1.03 [1.03 – 1.03]` | **`−39.368 MB (−97.45%)`** |
| Wasm bundle download (MB, Brotli) | `0` | `3.472 [3.472 – 3.472]` | `+3.472 MB` |
| Wasm load & init time (ms) | `0` | `964.8 [894.8 – 971.5]` (spread `76.7`) | `+964.8 ms` |
| PDF merge + compress time (ms) | `270.8 [267.81 – 358.71]` (spread `90.9`) | `298.6 [284.7 – 326.4]` (spread `41.7`) | `+27.8 ms` |
| Upload & round-trip time (ms) | `19,230.1 [19,084.4 – 19,336.6]` (spread `252.2`) | `532.2 [528.8 – 534.3]` (spread `5.5`) | `−18,697.9 ms` |
| **End-to-end time (ms)** | **`19,239.6 [19,095.4 – 19,347.4]`** (spread `252`, IQR `164.6`) | **`1,803.4 [1,708.6 – 1,824.2]`** (spread `115.6`, IQR `73.5`) | **`−17,436.2 ms (−90.63%)`** |
| Output PDF size (MB) | `1.03 [1.03 – 1.03]` | `1.03 [1.03 – 1.03]` | `0` (identical) |

Both modes produce the exact same output size (`1,080,129` bytes, 20 pages). Processing itself takes nearly the same time in Node.js (`270.8 ms`) and Chrome Wasm (`298.6 ms`); **virtually the entire 17.4-second gap comes from avoiding uploading 40.40 MB over a 20 Mbps link**. The one-time Wasm download + initialization cost (`3.472 MB`, `964.8 ms`) is paid off **18× over** on this payload.

### 4.2 Secondary check — unthrottled localhost (`--no-throttle`)
Source: `results/unthrottled/summary.json`, `results/unthrottled/raw-runs.json`.

| Metric | Baseline (Server) | Change (Client Wasm) | Delta (Wasm − Server) |
| :--- | :---: | :---: | :---: |
| Upload payload (MB) | `40.398 [40.398 – 40.398]` | `1.03 [1.03 – 1.03]` | `−39.368 MB (−97.45%)` |
| Wasm load & init time (ms) | `0` | `130.3 [120.9 – 139.8]` (spread `18.9`) | `+130.3 ms` |
| PDF merge + compress time (ms) | `321.58 [307.09 – 462.17]` | `321.8 [290.5 – 352.8]` | `+0.22 ms` |
| **End-to-end time (ms)** | **`1,391 [1,358.1 – 1,814]`** (spread `455.9`) | **`505.2 [466.1 – 543.9]`** (spread `77.8`) | **`−885.8 ms (−63.68%)`** |

Even with throttling disabled, client-side Wasm remains faster on this workload because streaming and buffering 40.40 MB over HTTP takes `~1 s` more than transferring `1.03 MB`.

## 5. Recommendation & When NOT to Use
- **Use client-side WebAssembly when:**
  - Users upload large, compressible PDFs over consumer Wi-Fi, mobile, or congested links (here: **−97.45%** upload bytes, **−90.63%** latency at 20 Mbps up).
  - Server CPU, ingress bandwidth, or temporary raw-file storage costs matter.
  - Privacy matters and unoptimized source documents should not leave the user's device.
- **Do NOT use client-side WebAssembly when:**
  - **Small payloads:** With a cold cache, downloading `3.472 MB` of `mupdf` Wasm (`~965 ms` at `50 Mbps` down) costs more time and total bytes than simply uploading a 1–2 MB PDF directly to the server.
  - **Already-compressed photo PDFs:** If documents mostly embed already-optimized JPEG/AVIF/WebP images, lossless `compress-images` yields much smaller savings than on raw bitmaps, so uploading raw files may be faster and simpler.
  - **Low-end mobile devices / background responsiveness:** Our prototype runs Wasm on the browser main thread and decodes `10.06 MB` of code plus `40.40 MB` of PDF buffers in memory; without offloading to a Web Worker, weak devices can freeze or hit memory limits.
  - **Strict server-side audit/trust:** If the backend must verify or archive the original unmodified PDFs anyway, client-side compression does not eliminate uploading the originals.

## 6. Limits of This Measurement
1. **Synthetic fixtures:** The 5 generated PDFs contain uncompressed RGB smooth-gradient/block images (ideal for lossless Flate compression: `40.40 MB → 1.03 MB`). Real-world scanned PDFs with camera noise or pre-compressed JPEGs will compress far less (and take longer to process).
2. **Emulated network & single machine:** Throttling uses Chromium CDP on localhost rather than a real WAN, packet loss, TLS handshake overhead, or cellular upload spikes; running server and browser on the same CPU also shares CPU cache/thermal headroom.
3. **Cold-start vs cached visits:** Every run uses a fresh browser context with Brotli compression enabled. Repeat visits with HTTP caching would avoid the `3.472 MB` / `~965 ms` download cost; conversely, servers without Brotli/gzip would transmit the full `~10.06 MB` decoded bundle.
4. **No Web Worker / peak memory profiling:** Peak browser heap/Wasm linear memory and main-thread blocking (long tasks / INP) were not measured.
5. **Reproducibility check:** A fresh local clone (`npm install` + `npm run measure -- --runs=1`) reproduced exact payload sizes (`40.398 MB`, `1.03 MB`, `3.472 MB`), server E2E `19,115.6 ms` (inside `[19,095.4 – 19,347.4]`), and client-Wasm E2E `1,669.3 ms` (`−91.27%`).

## 7. Sources (verified on 2026-12-29)
- `mupdf` npm package (`v1.28.6`, ESM, Artifex Software) — https://www.npmjs.com/package/mupdf (read: 2026-12-29)
- MuPDF.js official documentation — https://mupdfjs.readthedocs.io/en/latest/ (read: 2026-12-29)
- MuPDF documentation & JavaScript reference — https://mupdf.readthedocs.io/en/latest/ (read: 2026-12-29)
- Playwright (`v1.66.1`) official site / `CDPSession` API — https://playwright.dev/docs/api/class-cdpsession (read: 2026-12-29)
- Chrome DevTools Protocol `Network.emulateNetworkConditions` — https://chromedevtools.github.io/devtools-protocol/tot/Network/#method-emulateNetworkConditions (read: 2026-12-29)
