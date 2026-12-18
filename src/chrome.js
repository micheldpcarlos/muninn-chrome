import { execFileSync, spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "patchright";
import { prepareProfile, profilePath } from "./profiles.js";

const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const FIRST_PORT = 9222;

/** @param {string} profile */
const addressFile = profile => join(profilePath(profile), "devtools.json");

/** The id changes each time Chrome starts, so it tells one Chrome from another on the same port.
 * @param {string} address
 * @returns {Promise<string | undefined>} */
async function browserId(address) {
  try {
    const response = await fetch(`${address}/json/version`, { signal: AbortSignal.timeout(2000) });
    return /** @type {{ webSocketDebuggerUrl: string }} */ (await response.json()).webSocketDebuggerUrl;
  } catch {
    return undefined;
  }
}

/** Where a profile's Chrome listens, if it's open.
 * @param {string} profile
 * @returns {Promise<string | undefined>} */
export async function runningAddress(profile) {
  try {
    const { address, id } = JSON.parse(await readFile(addressFile(profile), "utf8"));
    return (await browserId(address)) === id ? address : undefined;
  } catch {
    return undefined;
  }
}

/** @param {number} port
 * @returns {Promise<boolean>} */
const isFree = port =>
  new Promise(resolve => {
    const server = createServer();
    server.once("error", () => resolve(false));
    server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
  });

// Not port 0, which lets Chrome choose but also makes it tell pages it's automated.
async function freePort() {
  for (let port = FIRST_PORT; port < FIRST_PORT + 100; port++) if (await isFree(port)) return port;
  throw new Error(`No free port from ${FIRST_PORT} to ${FIRST_PORT + 99}`);
}

/** Finds where this profile's Chrome already listens, for a launch that forwarded to it.
 * @param {string} folder
 * @returns {Promise<{ address: string, id: string } | undefined>} */
async function runningChrome(folder) {
  for (let port = FIRST_PORT; port < FIRST_PORT + 100; port++) {
    const address = `http://127.0.0.1:${port}`;
    const id = await browserId(address);
    if (!id) continue;
    try {
      const [pid] = execFileSync("/usr/sbin/lsof", ["-t", `-iTCP:${port}`, "-sTCP:LISTEN"]).toString().split("\n");
      const command = execFileSync("/bin/ps", ["-o", "command=", "-p", pid]).toString().trim();
      // The whole folder, not a prefix of it: "work" must not pass for "work2".
      const flag = `--user-data-dir=${folder}`;
      if (command.includes(`${flag} `) || command.endsWith(flag)) return { address, id };
    } catch {
      // The port belongs to something else, or lsof or ps failed.
    }
  }
  return undefined;
}

/** @param {string} profile */
async function launch(profile) {
  const folder = await prepareProfile(profile);
  const port = await freePort();
  const address = `http://127.0.0.1:${port}`;
  const args = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${folder}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--start-maximized",
    // A copied profile would otherwise bring back the passwords that were left out.
    "--disable-sync",
  ];
  // Launching from the Dock can inherit a translated (Rosetta) state from launchd, and a
  // universal binary then takes its x86-64 slice even when spawned by an arm64 parent.
  const native = process.platform === "darwin" && process.arch === "arm64";
  const chrome = native
    ? spawn("/usr/bin/arch", ["-arm64", CHROME, ...args], { detached: true, stdio: "ignore" })
    : spawn(CHROME, args, { detached: true, stdio: "ignore" });
  /** @type {Error | undefined} */
  let failure;
  chrome.once("error", error => (failure = new Error(`Couldn't open Chrome: ${error.message}`)));
  chrome.once("exit", () => (failure ??= new Error(`Chrome closed at once. Is "${profile}" already open?`)));
  chrome.unref();

  for (let i = 0; i < 120; i++) {
    const id = await browserId(address);
    if (id) {
      // A parallel launch may have taken the port; only trust it when it's this profile's.
      const found = await runningChrome(folder);
      if (found) {
        await writeFile(addressFile(profile), JSON.stringify(found), { mode: 0o600 });
        return found.address;
      }
    }
    if (failure) {
      // The launch forwarded to a Chrome of this profile that was already running.
      const found = await runningChrome(folder);
      if (found) {
        await writeFile(addressFile(profile), JSON.stringify(found), { mode: 0o600 });
        return found.address;
      }
      throw failure;
    }
    await sleep(250);
  }
  throw new Error("Chrome didn't open its debugging port");
}

/**
 * Opens a profile, or joins it if it's already open. Closing the returned browser only
 * disconnects from it; `closeChrome` quits Chrome.
 * @param {string} [profile]
 */
export async function openChrome(profile = "default") {
  return connect((await runningAddress(profile)) ?? (await launch(profile)));
}

/**
 * Joins a profile that's already open, and never opens one: for reads, which have
 * nothing to look at in a Chrome that just started.
 * @param {string} [profile]
 */
export async function joinChrome(profile = "default") {
  const address = await runningAddress(profile);
  if (!address) throw new Error(`"${profile}" isn't open. Open it with: muninn open --profile ${profile}`);
  return connect(address);
}

/** @param {string} address */
async function connect(address) {
  // Without this, pages would be forced to light mode and downloads taken over.
  const browser = await chromium.connectOverCDP(address, { noDefaults: true });
  return { address, browser, context: browser.contexts()[0] };
}

/** Quits a profile's Chrome, which saves its cookies. Returns false if it wasn't open.
 * @param {string} [profile] */
export async function closeChrome(profile = "default") {
  const address = await runningAddress(profile);
  if (!address) return false;
  const browser = await chromium.connectOverCDP(address);
  const session = await browser.newBrowserCDPSession();
  // Chrome may go away before it answers.
  await session.send("Browser.close").catch(() => {});
  for (let i = 0; i < 40 && (await browserId(address)); i++) await sleep(250);
  return true;
}
