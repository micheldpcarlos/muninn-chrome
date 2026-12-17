// Opens public bot detection pages in a new profile and saves what they show.
// Run by hand with `npm run detectors`: the pages change, and your connection affects some results.
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SITES = {
  sannysoft: "https://bot.sannysoft.com/",
  rebrowser: "https://bot-detector.rebrowser.net/",
  deviceandbrowserinfo: "https://deviceandbrowserinfo.com/are_you_a_bot",
  incolumitas: "https://bot.incolumitas.com/",
  browserscan: "https://www.browserscan.net/bot-detection",
  creepjs: "https://abrahamjuliot.github.io/creepjs/",
  fingerprintscan: "https://fingerprint-scan.com/",
};

const home = await mkdtemp(join(tmpdir(), "muninn-detectors-"));
process.env.MUNINN_HOME = home;
const { closeChrome, openChrome } = await import("../src/index.js");
const screenshots = new URL("screenshots/", import.meta.url).pathname;
await mkdir(screenshots, { recursive: true });

const { context } = await openChrome("detectors");
for (const [name, url] of Object.entries(SITES)) {
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await page.waitForTimeout(12_000);
    await page.screenshot({ path: join(screenshots, `${name}.png`), fullPage: true });
    console.log(`\n### ${name}\n${(await page.locator("body").innerText()).slice(0, 6000)}`);
  } catch (error) {
    console.log(`\n### ${name} failed: ${/** @type {Error} */ (error).message.split("\n")[0]}`);
  }
}
await closeChrome("detectors");
await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
process.exit();
