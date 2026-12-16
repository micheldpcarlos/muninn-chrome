#!/usr/bin/env node
import { parseArgs } from "node:util";
import { closeChrome, openChrome, runningAddress } from "./chrome.js";
import { copyProfile, listChromeProfiles, listProfiles } from "./profiles.js";

const HELP = `Usage:
  muninn open [url] [--profile name]
  muninn close [--profile name]
  muninn list
  muninn copy <chrome profile> [name] [--with-passwords]

The profile is "default" unless you name one.`;

/** @param {string} text */
function toUrl(text) {
  if (/^(localhost|127\.0\.0\.1)\b/.test(text)) return `http://${text}`;
  return /^(https?|file|chrome|about):/.test(text) ? text : `https://${text}`;
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      profile: { type: "string", short: "p", default: "default" },
      "with-passwords": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const [command, first, second] = positionals;

  if (values.help || !command) return console.log(HELP);
  if (command === "open") {
    const { address, context } = await openChrome(values.profile);
    if (first) await (await context.newPage()).goto(toUrl(first), { waitUntil: "commit" });
    return console.log(`"${values.profile}" is open, DevTools at ${address}`);
  }
  if (command === "close") {
    const closed = await closeChrome(values.profile);
    return console.log(`"${values.profile}" ${closed ? "closed" : "wasn't open"}`);
  }
  if (command === "list") {
    console.log("Yours, for scripts and agents:");
    for (const name of await listProfiles()) {
      const address = await runningAddress(name);
      console.log(`  ${name}${address ? `  open at ${address}` : ""}`);
    }
    console.log("\nIn your everyday Chrome, to copy from:");
    for (const { folder, name, account } of await listChromeProfiles()) {
      console.log(`  ${folder}  ${name}${account ? `  ${account}` : ""}`);
    }
    return;
  }
  if (command === "copy" && first) {
    const name = second ?? "default";
    await copyProfile(first, name, { passwords: values["with-passwords"] });
    return console.log(`Copied. Open it with: muninn open --profile ${name}`);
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
