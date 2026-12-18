#!/usr/bin/env node
import { parseArgs } from "node:util";
import { closeChrome, joinChrome, openChrome, runningAddress } from "./chrome.js";
import { copyProfile, listChromeProfiles, listProfiles } from "./profiles.js";
import {
  DEFAULT_ATTRIBUTES,
  axJson,
  axText,
  boxOf,
  domAttrs,
  frameLines,
  frontPage,
  listPageUrls,
  pickPage,
} from "./read.js";

const HELP = `Usage:
  muninn open [url] [--profile name]
  muninn close [--profile name]
  muninn list
  muninn copy <chrome profile> [name] [--with-passwords]
  muninn pages [--profile name]
  muninn front <url fragment> [--profile name]
  muninn ax <url fragment> [--grep text] [--json] [--profile name]
  muninn box <url fragment> <css selector> [--profile name]
  muninn frames <url fragment> [--profile name]
  muninn dom <url fragment> <css selector> [--attr a,b] [--profile name]

The profile is "default" unless you name one. The read commands pick the one page
whose URL contains the fragment; a fragment that matches none or several pages is
an error. They only read, and only a profile that's already open: writes go through
your UI tool or a script.`;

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
      grep: { type: "string" },
      json: { type: "boolean", default: false },
      attr: { type: "string" },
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
  if (command === "pages") {
    const { context } = await joinChrome(values.profile);
    const urls = await listPageUrls(context);
    return console.log(urls.join("\n") || "(no pages open)");
  }
  const needsSelector = command === "box" || command === "dom";
  if (["front", "ax", "frames"].includes(command) || needsSelector) {
    if (!first || (needsSelector && !second)) throw new Error(HELP);
    const { context } = await joinChrome(values.profile);
    const page = await pickPage(context, first);
    if (command === "front") return console.log(await frontPage(page));
    if (command === "frames") return console.log((await frameLines(page)).join("\n"));
    if (command === "box") return console.log(JSON.stringify(await boxOf(page, second)));
    if (command === "ax") {
      return console.log(
        values.json ? JSON.stringify(await axJson(page)) : await axText(page, { grep: values.grep }),
      );
    }
    const named = values.attr?.split(",").map(name => name.trim()).filter(Boolean);
    return console.log(JSON.stringify(await domAttrs(page, second, named?.length ? named : DEFAULT_ATTRIBUTES)));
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
