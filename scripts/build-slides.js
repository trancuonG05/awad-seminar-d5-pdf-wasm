import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const HTML_PATH = path.join(ROOT_DIR, "slides", "slides.html");
const PDF_PATH = path.join(ROOT_DIR, "slides.pdf");

async function launchBrowser() {
  const attempts = [
    { label: "playwright-chromium", opts: { headless: true } },
    { label: "chrome", opts: { headless: true, channel: "chrome" } },
    { label: "msedge", opts: { headless: true, channel: "msedge" } },
  ];
  let lastErr;
  for (const a of attempts) {
    try {
      return await chromium.launch(a.opts);
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(`Could not launch browser: ${lastErr?.message}`);
}

async function main() {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(pathToFileURL(HTML_PATH).href, { waitUntil: "load" });
    await page.pdf({
      path: PDF_PATH,
      width: "1280px",
      height: "720px",
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: 0, right: 0, bottom: 0, left: 0 },
    });
    console.log(`Generated ${PDF_PATH}`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

