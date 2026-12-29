# Self-Assessment Report

Team: `23120225`, `23120226`, `23120229` · Topic: **D5 — Client-Side WebAssembly vs Node.js Server PDF Merge & Compression**

| # | Criterion | Max | Claimed | Evidence |
| :-: | :--- | :-: | :-: | :--- |
| 1 | The question and the baseline | 15 | 15 | `REPORT.md` §1–§3 (one clear question with units `MB`/`ms`, fixed inputs/environment listed); shared `src/pipeline.js` (`mupdf 1.28.6`, identical save options) so only execution location changes. The 24-byte length-prefix framing header on the baseline upload is explicitly documented (`0.00005%` of `40.398 MB`). |
| 2 | The measurement re-runs | 30 | 28 | `README.md` (fresh-clone steps ending in `npm run measure`); `scripts/measure.js`; raw logs for all 5 alternating runs in `results/raw-runs.json`, `results/raw-runs.csv`, and `results/summary.json` (median, min, max, spread, IQR); secondary check in `results/unthrottled/`. Small −2 margin for cross-machine timing differences. |
| 3 | Findings and recommendation | 20 | 19 | `REPORT.md` §4 (measured deltas & costs: `3.472 MB` Brotli, `964.8 ms` cold-start load, `10.06 MB` decoded), §5 (when to use & 4 when-NOT-to-use cases), §6 (5 measurement limits including synthetic RGB fixtures and CDP throttling). Small −1 margin for synthetic rather than real JPEG-heavy scanned PDFs. |
| 4 | The talk | 15 | 12 | `TALK.md` (`https://youtu.be/vwVa8Bwo0Dk`, `7:40` ≤ `8:00`, team: `23120225`, `23120226`, `23120229`); `slides.pdf` (9 slides: question `00:00–00:45`, real log `02:18–03:07`, headline numbers + spread `03:08–04:22`, recommendation `06:05–06:51`, limits & sources `06:52–07:40`). |
| 5 | Sources and facts | 10 | 10 | `REPORT.md` §7 (5 official documentation sources verified on `2026-12-29`); exact installed versions cross-checked locally (`node v24.11.0`, `mupdf 1.28.6`, `playwright 1.66.1`, `chrome 159.0.8154.113`). |
| 6 | AI-LOG.md | 10 | 10 | `AI-LOG.md` (6 concrete entries listing tool, part, generated output, and real Changed/Rejected corrections with how caught — e.g., wrong initial guessed package versions, `README.md` clone-path bug, random-noise fixture change, missing `--out-dir=` flag). |
| | **Total** | **100** | **94** | Matches zip filename `23120225-23120226-23120229_94.zip` |

## What we did not manage
- We used synthetic uncompressed RGB slide-like PDFs (`scripts/generate-fixtures.js`) instead of a corpus of real-world JPEG-heavy scanned PDFs, so compression savings are higher than typical real-world scans (`REPORT.md` §6.1).
- We did not measure peak JS/Wasm heap memory, main-thread blocking (INP), or offload MuPDF Wasm to a Web Worker (`REPORT.md` §6.4).
- We measured only on one desktop laptop with CDP-emulated throttling rather than a real WAN connection or low-end mobile device (`REPORT.md` §6.2).
- The temporary fresh-clone smoke-test log (`--runs=1`) was not committed inside `results/` (`REPORT.md` §6.5).
