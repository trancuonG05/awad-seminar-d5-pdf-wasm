# D5 Seminar — Client-Side WebAssembly vs Node.js Server PDF Merge & Compression

**Question:** For a fixed set of 5 image-heavy PDFs (~40.4 MB total), how do bytes uploaded (MB) and end-to-end processing time (ms) change when PDF compression/merging runs client-side in WebAssembly (with Wasm bundle download cost included) instead of on a local Node.js server?

Both modes run the **exact same `mupdf` WebAssembly pipeline** (`src/pipeline.js`, save options: `compress,compress-images,garbage=4,clean`). Only the execution location differs.

## Prerequisites

- Node.js 20+ (tested on Node `v24.11.0`)
- Google Chrome, Microsoft Edge, **or** Playwright Chromium (`npx playwright install chromium`)

## From Fresh Clone to Measurement

```bash
git clone https://github.com/trancuonG05/awad-seminar-d5-pdf-wasm.git
cd awad-seminar-d5-pdf-wasm
npm install
npm run measure
```

> **Note:** On Windows PowerShell where `npm.ps1` is blocked by execution policy, use `npm.cmd install` and `npm.cmd run measure`.

`npm run measure` automatically:
1. Generates 5 deterministic image-heavy PDFs (~8.08 MB each, ~40.40 MB total) into `data/` if missing.
2. Starts the local Node.js server on an ephemeral localhost port.
3. Runs **5 alternating runs** per mode in **fresh Chromium contexts** (so cold-start Wasm download cost is always included) under CDP network throttling (`20 Mbps` upload, `50 Mbps` download, `20 ms` latency).
4. Prints median and `[min - max]` spread to the terminal.
5. Writes raw logs and summary to `results/`:
   - `results/raw-runs.json`
   - `results/raw-runs.csv`
   - `results/summary.json`

## Optional Flags

```bash
# Custom run count or network profile
node scripts/measure.js --runs=5 --upload-mbps=10 --download-mbps=50 --latency-ms=40

# Unthrottled localhost baseline
node scripts/measure.js --runs=5 --no-throttle

# Regenerate fixtures manually
npm run generate

# Start interactive UI manually at http://127.0.0.1:3000
npm start
```

