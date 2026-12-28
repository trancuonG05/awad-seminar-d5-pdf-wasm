# AI-LOG

| Date | Tool | Part | What it generated | Changed / Rejected & How we caught it |
| :--- | :--- | :--- | :--- | :--- |
| 2026-12-29 | Antigravity (Gemini) | Project scaffolding, `src/pipeline.js`, `src/server.js`, `scripts/generate-fixtures.js`, `scripts/measure.js` | Initial project structure, MuPDF Wasm pipeline, fixture generator, and Playwright benchmark script | **Changed (1):** Initially pinned `"mupdf": "^1.27.0"` and `"playwright": "^1.52.0"` in `package.json` before checking npm. After installing from the real npm registry, verified installed versions were `mupdf ^1.28.6` and `playwright ^1.66.1`. **Changed (2):** Initial scaffolding was placed in the workspace root; moved into a dedicated `d5-pdf-wasm/` subdirectory per team request. **Changed (3):** Initial fixture generator added random pixel noise, making lossless Flate compression only reach 28.01 MB from 36.64 MB; updated to deterministic smooth gradient + geometric blocks (~40.40 MB → 1.03 MB) and documented this as a measurement limit in `REPORT.md`. |

