import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

const root = await mkdtemp(join(tmpdir(), "muninn-chrome-"));
process.env.MUNINN_HOME = join(root, "everyday");
const { closeChrome, copyProfile, listChromeProfiles, listProfiles, openChrome } = await import("../src/index.js");

const server = createServer((request, response) => {
  if (request.url === "/login") response.setHeader("set-cookie", "session=mine; Max-Age=86400");
  response.setHeader("content-type", "text/html");
  response.end(`<title>${request.headers.cookie ?? "signed out"}</title>`);
});
let site = "";

/** @param {string} profile @param {string} path */
async function title(profile, path) {
  const { context } = await openChrome(profile);
  const page = await context.newPage();
  await page.goto(site + path);
  return page.title();
}

before(async () => {
  await new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(undefined)));
  site = `http://127.0.0.1:${/** @type {import("node:net").AddressInfo} */ (server.address()).port}`;
});
after(async () => {
  for (const name of await listProfiles()) await closeChrome(name);
  // "source" lives under the other root; a failed first test leaves it open.
  process.env.MUNINN_HOME = join(root, "everyday");
  for (const name of await listProfiles()) await closeChrome(name);
  server.close();
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
});

test("a login is kept after Chrome quits, and can be copied to another profile", async () => {
  await title("source", "/login");
  assert.equal(await title("source", "/"), "session=mine");
  assert.equal(await closeChrome("source"), true);
  assert.equal(await closeChrome("source"), false);
  assert.equal(await title("source", "/"), "session=mine");

  // The profile above stands in for an everyday Chrome.
  process.env.CHROME_USER_DATA = join(root, "everyday", "source");
  process.env.MUNINN_HOME = join(root, "copies");
  const [everyday] = await listChromeProfiles();
  assert.equal(everyday.folder, "Default");
  await assert.rejects(copyProfile("Default", "copy"), /Quit Chrome first/);
  assert.deepEqual(await listProfiles(), []);

  process.env.MUNINN_HOME = join(root, "everyday");
  await closeChrome("source");
  await writeFile(join(root, "everyday/source/Default/Login Data"), "secret");
  process.env.MUNINN_HOME = join(root, "copies");

  await copyProfile(everyday.name, "copy");
  await assert.rejects(copyProfile("Default", "copy"), /already exists/);
  const files = await readdir(join(root, "copies/copy/Default"));
  assert.ok(files.includes("Cookies") || files.includes("Network"));
  assert.ok(!files.some(file => /^(Login|Web) Data|Account|Sync Data/.test(file)), files.join());
  assert.equal(await title("copy", "/"), "session=mine");

  await copyProfile("Default", "with-passwords", { passwords: true });
  assert.equal(await readFile(join(root, "copies/with-passwords/Default/Login Data"), "utf8"), "secret");
});

test("two profiles are open at once without sharing logins", async () => {
  assert.equal(await title("copy", "/"), "session=mine");
  assert.equal(await title("other", "/"), "signed out");
  const [one, two] = [await openChrome("copy"), await openChrome("other")];
  assert.notEqual(one.address, two.address);
});

test("pages don't see the usual signs of automation", async () => {
  const { context } = await openChrome("other");
  const page = await context.newPage();
  await page.goto(site);
  const seen = await page.evaluate(
    () => ({ webdriver: navigator.webdriver, headless: /Headless/.test(navigator.userAgent) }),
    undefined,
    { isolatedContext: false },
  );
  assert.deepEqual(seen, { webdriver: false, headless: false });
});

test("names can't point outside the profiles folder", async () => {
  await assert.rejects(openChrome("../elsewhere"), /can't be a profile name/);
  await assert.rejects(copyProfile("Default", ".."), /can't be a profile name/);
  await assert.rejects(copyProfile("Nobody", "nobody"), /no profile "Nobody"/);
});
