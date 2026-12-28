import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mupdf from "mupdf";
import { mergeAndCompressPdfs, SAVE_OPTIONS } from "./pipeline.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const DATA_DIR = path.join(ROOT_DIR, "data");
const MUPDF_DIST_DIR = path.join(ROOT_DIR, "node_modules", "mupdf", "dist");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm",
  ".json": "application/json; charset=utf-8",
  ".pdf": "application/pdf",
};

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      chunks.push(chunk);
      total += chunk.length;
    });
    req.on("end", () => resolve(Buffer.concat(chunks, total)));
    req.on("error", reject);
  });
}

function sendJson(res, statusCode, payload) {
  const body = Buffer.from(JSON.stringify(payload));
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.byteLength,
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function serveFile(req, res, filePath, { allowBrotli = false, noCache = true } = {}) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    sendJson(res, 404, { error: "Not found", path: filePath });
    return;
  }

  const ext = path.extname(filePath);
  const contentType = MIME_TYPES[ext] || "application/octet-stream";
  const acceptEncoding = String(req.headers["accept-encoding"] || "");
  const brPath = `${filePath}.br`;

  const headers = {
    "Content-Type": contentType,
    "Cache-Control": noCache ? "no-store" : "public, max-age=3600",
  };

  let targetPath = filePath;
  if (allowBrotli && acceptEncoding.includes("br") && fs.existsSync(brPath)) {
    targetPath = brPath;
    headers["Content-Encoding"] = "br";
  }

  const stat = fs.statSync(targetPath);
  headers["Content-Length"] = stat.size;
  res.writeHead(200, headers);
  fs.createReadStream(targetPath).pipe(res);
}

/**
 * Decode length-prefixed multi-PDF binary payload:
 * [uint32LE count] followed by count entries of [uint32LE length][raw bytes].
 */
function decodeMultiPdfPayload(buffer) {
  if (buffer.byteLength < 4) {
    throw new Error("Invalid payload: too short");
  }
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const count = view.getUint32(0, true);
  let offset = 4;
  const files = [];
  for (let i = 0; i < count; i++) {
    if (offset + 4 > buffer.byteLength) {
      throw new Error(`Invalid payload: missing length header for file ${i}`);
    }
    const len = view.getUint32(offset, true);
    offset += 4;
    if (offset + len > buffer.byteLength) {
      throw new Error(`Invalid payload: truncated body for file ${i}`);
    }
    files.push(new Uint8Array(buffer.buffer, buffer.byteOffset + offset, len));
    offset += len;
  }
  return files;
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
    const pathname = reqUrl.pathname;

    try {
      if (req.method === "GET" && pathname === "/api/health") {
        sendJson(res, 200, { ok: true, saveOptions: SAVE_OPTIONS });
        return;
      }

      if (req.method === "GET" && pathname === "/api/fixtures") {
        const manifestPath = path.join(DATA_DIR, "manifest.json");
        if (!fs.existsSync(manifestPath)) {
          sendJson(res, 404, { error: "Fixtures not generated. Run npm run generate first." });
          return;
        }
        serveFile(req, res, manifestPath, { noCache: true });
        return;
      }

      if (req.method === "POST" && pathname === "/api/process-server") {
        const reqStart = performance.now();
        const body = await readRawBody(req);
        const receiveDone = performance.now();

        const pdfArrays = decodeMultiPdfPayload(body);
        const procStart = performance.now();
        const result = mergeAndCompressPdfs(mupdf, pdfArrays, SAVE_OPTIONS);
        const procDone = performance.now();

        sendJson(res, 200, {
          mode: "server",
          fileCount: pdfArrays.length,
          totalPages: result.totalPages,
          inputBytes: result.totalInputBytes,
          outputBytes: result.outputBytesLength,
          uploadBytesReceived: body.byteLength,
          serverReceiveMs: Number((receiveDone - reqStart).toFixed(2)),
          serverProcessMs: Number((procDone - procStart).toFixed(2)),
          saveOptions: SAVE_OPTIONS,
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/upload-result") {
        const reqStart = performance.now();
        const body = await readRawBody(req);
        const receiveDone = performance.now();

        sendJson(res, 200, {
          mode: "client-wasm",
          uploadBytesReceived: body.byteLength,
          serverReceiveMs: Number((receiveDone - reqStart).toFixed(2)),
          saveOptions: SAVE_OPTIONS,
        });
        return;
      }

      if (req.method === "GET" && pathname === "/") {
        serveFile(req, res, path.join(PUBLIC_DIR, "index.html"));
        return;
      }

      if (req.method === "GET" && pathname === "/app.js") {
        serveFile(req, res, path.join(PUBLIC_DIR, "app.js"));
        return;
      }

      if (req.method === "GET" && pathname === "/pipeline.js") {
        serveFile(req, res, path.join(ROOT_DIR, "src", "pipeline.js"));
        return;
      }

      if (req.method === "GET" && pathname.startsWith("/mupdf/")) {
        const rel = pathname.slice("/mupdf/".length);
        const safePath = path.normalize(path.join(MUPDF_DIST_DIR, rel));
        if (!safePath.startsWith(MUPDF_DIST_DIR)) {
          sendJson(res, 403, { error: "Forbidden" });
          return;
        }
        serveFile(req, res, safePath, { allowBrotli: true, noCache: true });
        return;
      }

      if (req.method === "GET" && pathname.startsWith("/data/")) {
        const rel = pathname.slice("/data/".length);
        const safePath = path.normalize(path.join(DATA_DIR, rel));
        if (!safePath.startsWith(DATA_DIR)) {
          sendJson(res, 403, { error: "Forbidden" });
          return;
        }
        serveFile(req, res, safePath, { noCache: true });
        return;
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT || 3000);
  const server = createServer();
  server.listen(port, "127.0.0.1", () => {
    console.log(`D5 PDF Wasm server listening at http://127.0.0.1:${port}`);
  });
}

