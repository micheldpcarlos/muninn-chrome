#!/usr/bin/env node
import { parseArgs } from "node:util";
import { closeChrome, openChrome, runningAddress } from "./chrome.js";
import { copyProfile, listChromeProfiles, listProfiles } from "./profiles.js";

const HELP = `Usage:
  muninn new <name>                  make a profile and open it
  muninn open [name] [url]           open a profile, "default" unless you name one
  muninn close [name]                quit its Chrome
  muninn list                        your profiles, and the ones in Chrome you can copy
  muninn copy <chrome profile> <name> [--with-passwords]`;

/** @param {string | undefined} text */
const isUrl = text => /[.:/]/.test(text ?? "");

/** @param {string} text */
function toUrl(text) {
  if (/^(localhost|127\.0\.0\.1)\b/.test(text)) return `http://${text}`;
  return /^(https?|file|chrome|about):/.test(text) ? text : `https://${text}`;
}

/** @param {string} name @param {string} [url] */
async function open(name, url) {
  const { address, context } = await openChrome(name);
  if (url) await (await context.newPage()).goto(toUrl(url), { waitUntil: "commit" });
  console.log(`"${name}" is open, DevTools at ${address}`);
}

async function list() {
  console.log("Your Muninn profiles:");
  const names = await listProfiles();
  if (!names.length) console.log("  none yet, make one with: muninn new <name>");
  for (const name of names) {
    const address = await runningAddress(name);
    console.log(`  ${name}${address ? `  open at ${address}` : ""}`);
  }
  console.log("\nIn your everyday Chrome, to copy from:");
  for (const { folder, name, account } of await listChromeProfiles()) {
    console.log(`  ${folder}  ${name}${account ? `  ${account}` : ""}`);
  }
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      "with-passwords": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const [command, ...rest] = positionals;
  if (values.help || !command) return console.log(HELP);

  if (command === "new" && rest.length === 1) {
    const [name] = rest;
    if ((await listProfiles()).includes(name)) throw new Error(`"${name}" already exists, open it with: muninn open ${name}`);
    console.log("Making the profile, this takes up to half a minute…");
    return open(name);
  }
  if (command === "open" && rest.length <= 2) {
    const [name, url] = isUrl(rest[0]) ? ["default", ...rest] : [rest[0] ?? "default", rest[1]];
    if (!(await listProfiles()).includes(name)) {
      if (name !== "default") throw new Error(`There's no profile "${name}", make it with: muninn new ${name}`);
      console.log("Making your first profile, this takes up to half a minute…");
    }
    return open(name, url);
  }
  if (command === "close" && rest.length <= 1) {
    const name = rest[0] ?? "default";
    return console.log(`"${name}" ${(await closeChrome(name)) ? "closed" : "wasn't open"}`);
  }
  if (command === "list" && !rest.length) return list();
  if (command === "copy" && rest.length === 2) {
    await copyProfile(rest[0], rest[1], { passwords: values["with-passwords"] });
    return console.log(`Copied. Open it with: muninn open ${rest[1]}`);
  }
  throw new Error(HELP);
}

try {
  await main();
  process.exit(); // The connection to Chrome would keep this running.
} catch (error) {
  console.error(/** @type {Error} */ (error).message);
  process.exit(1);
}
