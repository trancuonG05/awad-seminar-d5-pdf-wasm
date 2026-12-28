Repository: https://github.com/trancuonG05/awad-seminar-d5-pdf-wasm

# D5 — Client-Side WebAssembly vs Node.js Server PDF Merge & Compression

## 1. Question
For a fixed set of 5 image-heavy PDFs (~40.40 MB total), how do **bytes uploaded (MB)** and **end-to-end processing time (ms)** change when PDF compression/merging runs client-side in WebAssembly (with Wasm bundle download cost included) instead of on a local Node.js server?

## 2. Setup
- **Machine:** `<fill from results/summary.json>`
- **Versions:** Node.js `<version>`, `mupdf` `<version>`, Playwright `<version>`, Browser `<channel + version>`
- **Data:** 5 deterministic uncompressed image-heavy PDFs (`sample-1.pdf`–`sample-5.pdf`), 4 pages each (20 pages total), 840×840 RGB bitmap per page, ~8.08 MB/file (~40.40 MB total), generated via `npm run generate`.
- **Network profile:** CDP throttling (`20 Mbps` upload, `50 Mbps` download, `20 ms` RTT), fresh browser context per run.
- **Held fixed:** Exact same input PDFs, exact same `src/pipeline.js` (`mupdf` Wasm), exact same save options (`compress,compress-images,garbage=4,clean`), same machine, same network profile, alternating run order (5 runs per mode).

## 3. Baseline vs Change
- **Baseline (Server-side):** Browser uploads all 5 raw PDFs to `POST /api/process-server`; Node.js merges and compresses them with `mupdf` and returns JSON confirmation.
- **Change (Client-side Wasm):** Fresh browser context downloads `mupdf` JS + `.wasm` bundle (Brotli-compressed over the wire), merges and compresses locally with the identical pipeline, then uploads only the single merged PDF to `POST /api/upload-result`.

## 4. Results (5 runs, median and spread)
> Fill directly from `results/summary.json` after running `npm run measure`.

| Metric | Baseline (Server) | Change (Client Wasm) | Delta |
| :--- | :---: | :---: | :---: |
| Upload payload (MB) | `<median [min–max]>` | `<median [min–max]>` | `<delta / %>` |
| Wasm bundle download (MB) | `0` | `<median [min–max]>` | `+<MB>` |
| End-to-end time (ms) | `<median [min–max]>` | `<median [min–max]>` | `<delta / %>` |
| Wasm load time (ms) | `0` | `<median [min–max]>` | — |
| Processing time (ms) | `<median [min–max]>` | `<median [min–max]>` | — |
| Output PDF size (MB) | `<median [min–max]>` | `<median [min–max]>` | `0` |

## 5. Recommendation & When NOT to Use
- **Use client-side WebAssembly when:** upload bandwidth is limited/expensive, documents are large and compressible, server CPU/storage egress costs matter, or user privacy requires files not to leave the device unoptimized.
- **Do NOT use client-side WebAssembly when:**
  - Total file size is small (the cold-start `.wasm` bundle download dominates the total time).
  - PDFs contain already heavily compressed JPEG/AVIF photos (lossless `compress-images` yields smaller upload savings).
  - Users are on low-end mobile devices where main-thread Wasm execution causes jank or high memory pressure.

## 6. Limits of This Measurement
- Synthetic uncompressed RGB slide-like fixtures represent a strong case for lossless Flate compression; real-world mixed/JPEG-heavy PDFs will compress less.
- Measured on a single desktop machine using CDP-emulated throttling rather than a real WAN connection or low-end phone.
- First-load Wasm download is measured with Brotli compression enabled on a fresh context; repeat visits with HTTP caching would be faster.

## 7. Sources (with date read)
- MuPDF.js npm package & README (`mupdf` v1.28.6) — https://www.npmjs.com/package/mupdf (read: 2026-12-29)
- MuPDF.js official documentation — https://mupdfjs.readthedocs.io/en/latest/ (read: 2026-12-29)
- MuPDF JavaScript reference — https://mupdf.readthedocs.io/en/latest/reference/javascript/ (read: 2026-12-29)
- Playwright network emulation / CDP docs — https://playwright.dev/docs/api/class-cdpsession (read: 2026-12-29)

