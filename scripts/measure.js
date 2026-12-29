import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "../src/server.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const RESULTS_DIR = path.join(ROOT_DIR, "results");
const PKG_JSON = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, "package.json"), "utf8"));
const MUPDF_PKG = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, "node_modules", "mupdf", "package.json"), "utf8"));

function parseArg(name, defaultValue) {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : defaultValue;
}

const RUNS = Math.max(1, Number(parseArg("runs", "5")));
const UPLOAD_MBPS = Number(parseArg("upload-mbps", "20"));
const DOWNLOAD_MBPS = Number(parseArg("download-mbps", "50"));
const LATENCY_MS = Number(parseArg("latency-ms", "20"));
const NO_THROTTLE = process.argv.includes("--no-throttle");
const OUT_DIR_ARG = parseArg("out-dir", "");
const ACTIVE_RESULTS_DIR = OUT_DIR_ARG ? path.resolve(ROOT_DIR, OUT_DIR_ARG) : RESULTS_DIR;

function mb(bytes) {
  return Number((bytes / (1024 * 1024)).toFixed(3));
}

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const median =
    n % 2 === 1
      ? sorted[(n - 1) / 2]
      : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  const q1 = sorted[Math.floor((n - 1) * 0.25)];
  const q3 = sorted[Math.floor((n - 1) * 0.75)];
  return {
    n,
    min: Number(sorted[0].toFixed(3)),
    median: Number(median.toFixed(3)),
    max: Number(sorted[n - 1].toFixed(3)),
    spread: Number((sorted[n - 1] - sorted[0]).toFixed(3)),
    iqr: Number((q3 - q1).toFixed(3)),
    values: values.map((v) => Number(v.toFixed(3))),
  };
}

function ensureFixtures() {
  const manifestPath = path.join(DATA_DIR, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    console.log("Fixtures missing — running generate-fixtures.js...");
    execFileSync(process.execPath, [path.join(__dirname, "generate-fixtures.js")], { stdio: "inherit" });
  }
  return JSON.parse(fs.readFileSync(manifestPath, "utf8"));
}

async function launchBrowser() {
  const attempts = [
    { label: "playwright-chromium", opts: { headless: true } },
    { label: "chrome", opts: { headless: true, channel: "chrome" } },
    { label: "msedge", opts: { headless: true, channel: "msedge" } },
  ];
  let lastErr;
  for (const a of attempts) {
    try {
      const browser = await chromium.launch(a.opts);
      return { browser, browserChannel: a.label };
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(
    `Could not launch Chromium/Chrome/Edge. Run "npx playwright install chromium" and retry.\nLast error: ${lastErr?.message}`
  );
}

async function runSingle(browser, baseUrl, mode, runIndex) {
  // Fresh context ensures zero cached Wasm bundle or JS module across runs
  const context = await browser.newContext({ bypassCSP: true });
  const page = await context.newPage();

  try {
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });

    // Pre-load fixture bytes before enabling throttling so throttling measures only the operation under test
    await page.evaluate(async () => {
      window.__cachedFixtures = await window.__loadFixtures();
    });

    // Override __runMode to reuse pre-loaded bytes cleanly while keeping exact same logic
    await page.evaluate(() => {
      const orig = window.__loadFixtures;
      window.__loadFixtures = async () => window.__cachedFixtures || orig();
    });

    if (!NO_THROTTLE) {
      const cdp = await context.newCDPSession(page);
      await cdp.send("Network.enable");
      await cdp.send("Network.emulateNetworkConditions", {
        offline: false,
        latency: LATENCY_MS,
        // CDP expects bytes per second
        downloadThroughput: (DOWNLOAD_MBPS * 1000 * 1000) / 8,
        uploadThroughput: (UPLOAD_MBPS * 1000 * 1000) / 8,
      });
    }

    const result = await page.evaluate(async (m) => {
      return window.__runMode(m);
    }, mode);

    return {
      run: runIndex,
      timestamp: new Date().toISOString(),
      ...result,
      inputMB: mb(result.inputBytes),
      outputMB: mb(result.outputBytes),
      uploadMB: mb(result.uploadBytes),
      wasmDownloadMB: mb(result.wasmDownloadBytes),
      wasmDecodedMB: mb(result.wasmDecodedBytes),
    };
  } finally {
    await context.close();
  }
}

function summarizeMode(runs) {
  return {
    uploadMB: stats(runs.map((r) => r.uploadMB)),
    endToEndMs: stats(runs.map((r) => r.endToEndMs)),
    wasmLoadMs: stats(runs.map((r) => r.wasmLoadMs)),
    wasmDownloadMB: stats(runs.map((r) => r.wasmDownloadMB)),
    processMs: stats(runs.map((r) => r.processMs)),
    uploadAndRoundTripMs: stats(runs.map((r) => r.uploadAndRoundTripMs)),
    outputMB: stats(runs.map((r) => r.outputMB)),
  };
}

function toCsv(runs) {
  const cols = [
    "run",
    "mode",
    "timestamp",
    "inputMB",
    "outputMB",
    "uploadMB",
    "wasmDownloadMB",
    "wasmDecodedMB",
    "totalPages",
    "wasmLoadMs",
    "processMs",
    "encodeMs",
    "uploadAndRoundTripMs",
    "serverReceiveMs",
    "endToEndMs",
  ];
  const lines = [cols.join(",")];
  for (const r of runs) {
    lines.push(cols.map((c) => JSON.stringify(r[c] ?? "")).join(","));
  }
  return lines.join("\n") + "\n";
}

async function main() {
  const manifest = ensureFixtures();
  fs.mkdirSync(ACTIVE_RESULTS_DIR, { recursive: true });

  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const { browser, browserChannel } = await launchBrowser();
  const browserVersion = browser.version();

  const networkProfile = NO_THROTTLE
    ? { throttled: false, description: "unthrottled localhost" }
    : {
        throttled: true,
        downloadMbps: DOWNLOAD_MBPS,
        uploadMbps: UPLOAD_MBPS,
        latencyMs: LATENCY_MS,
      };

  console.log("=== D5 Seminar Measurement ===");
  console.log(`Fixtures: ${manifest.fileCount} PDFs, ${mb(manifest.totalBytes)} MB total`);
  console.log(`Network: ${JSON.stringify(networkProfile)}`);
  console.log(`Runs per mode: ${RUNS}`);
  console.log(`Browser: ${browserChannel} (${browserVersion})`);
  console.log(`MuPDF: ${MUPDF_PKG.version} | Node: ${process.version}\n`);

  const allRuns = [];
  try {
    for (let i = 1; i <= RUNS; i++) {
      // Alternate order across runs to reduce drift bias
      const modes = i % 2 === 1 ? ["server", "client-wasm"] : ["client-wasm", "server"];
      for (const mode of modes) {
        const res = await runSingle(browser, baseUrl, mode, i);
        allRuns.push(res);
        console.log(
          `[Run ${i}/${RUNS}] ${mode.padEnd(11)} | upload=${res.uploadMB.toFixed(2)} MB | wasmDL=${res.wasmDownloadMB.toFixed(2)} MB | wasmLoad=${res.wasmLoadMs.toFixed(0)} ms | proc=${res.processMs.toFixed(0)} ms | total=${res.endToEndMs.toFixed(0)} ms`
        );
      }
    }
  } finally {
    await browser.close();
    server.close();
  }

  const serverRuns = allRuns.filter((r) => r.mode === "server");
  const wasmRuns = allRuns.filter((r) => r.mode === "client-wasm");

  const summary = {
    generatedAt: new Date().toISOString(),
    environment: {
      nodeVersion: process.version,
      platform: `${os.platform()} ${os.release()} (${os.arch()})`,
      cpuModel: os.cpus()[0]?.model || "unknown",
      cpuCores: os.cpus().length,
      totalMemoryGB: Number((os.totalmem() / (1024 ** 3)).toFixed(2)),
      browserChannel,
      browserVersion,
      mupdfVersion: MUPDF_PKG.version,
      playwrightVersion: PKG_JSON.devDependencies.playwright,
    },
    fixtures: {
      fileCount: manifest.fileCount,
      pagesPerFile: manifest.pagesPerFile,
      totalBytes: manifest.totalBytes,
      totalMB: mb(manifest.totalBytes),
    },
    networkProfile,
    runsPerMode: RUNS,
    modes: {
      server: summarizeMode(serverRuns),
      "client-wasm": summarizeMode(wasmRuns),
    },
    deltas: {
      uploadMBChange: Number(
        (
          summarizeMode(wasmRuns).uploadMB.median -
          summarizeMode(serverRuns).uploadMB.median
        ).toFixed(3)
      ),
      uploadReductionPct: Number(
        (
          (1 -
            summarizeMode(wasmRuns).uploadMB.median /
              summarizeMode(serverRuns).uploadMB.median) *
          100
        ).toFixed(2)
      ),
      endToEndMsChange: Number(
        (
          summarizeMode(wasmRuns).endToEndMs.median -
          summarizeMode(serverRuns).endToEndMs.median
        ).toFixed(2)
      ),
      endToEndPctChange: Number(
        (
          ((summarizeMode(wasmRuns).endToEndMs.median -
            summarizeMode(serverRuns).endToEndMs.median) /
            summarizeMode(serverRuns).endToEndMs.median) *
          100
        ).toFixed(2)
      ),
    },
  };

  fs.writeFileSync(path.join(ACTIVE_RESULTS_DIR, "raw-runs.json"), JSON.stringify(allRuns, null, 2));
  fs.writeFileSync(path.join(ACTIVE_RESULTS_DIR, "summary.json"), JSON.stringify(summary, null, 2));
  fs.writeFileSync(path.join(ACTIVE_RESULTS_DIR, "raw-runs.csv"), toCsv(allRuns));

  console.log("\n=== Summary (Median [Min - Max]) ===");
  const s = summary.modes.server;
  const w = summary.modes["client-wasm"];
  console.log(`Server upload (MB)     : ${s.uploadMB.median} [${s.uploadMB.min} - ${s.uploadMB.max}]`);
  console.log(`Client-Wasm upload (MB): ${w.uploadMB.median} [${w.uploadMB.min} - ${w.uploadMB.max}] (${summary.deltas.uploadReductionPct}% reduction)`);
  console.log(`Client-Wasm DL (MB)    : ${w.wasmDownloadMB.median} [${w.wasmDownloadMB.min} - ${w.wasmDownloadMB.max}]`);
  console.log(`Server E2E (ms)        : ${s.endToEndMs.median} [${s.endToEndMs.min} - ${s.endToEndMs.max}]`);
  console.log(`Client-Wasm E2E (ms)   : ${w.endToEndMs.median} [${w.endToEndMs.min} - ${w.endToEndMs.max}] (${summary.deltas.endToEndPctChange}% change)`);
  console.log(`\nSaved raw logs to ${ACTIVE_RESULTS_DIR}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

