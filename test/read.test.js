import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

const root = await mkdtemp(join(tmpdir(), "muninn-read-"));
process.env.MUNINN_HOME = join(root, "profiles");
const {
  axText,
  boxOf,
  closeChrome,
  domAttrs,
  frameLines,
  frontPage,
  listPageUrls,
  openChrome,
  pickPage,
} = await import("../src/index.js");

const server = createServer((request, response) => {
  response.setHeader("content-type", "text/html");
  if (request.url === "/frame") {
    response.end(`<title>Frame</title><p id="deep">deep text</p>`);
    return;
  }
  response.end(
    `<title>Read probe</title><h1>hello read tools</h1>` +
      `<input id="q" class="probe" value="v42"><span id="hidden" style="display:none"></span>` +
      `<iframe src="/frame"></iframe>`,
  );
});
let site = "";

before(async () => {
  await new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(undefined)));
  site = `http://127.0.0.1:${/** @type {import("node:net").AddressInfo} */ (server.address()).port}`;
});
after(async () => {
  await closeChrome("read");
  server.close();
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
});

test("read commands see pages, text, boxes, frames and attributes", async () => {
  await closeChrome("read").catch(() => {}); // An interrupted earlier run may have left one.
  const { context } = await openChrome("read");
  const page = await context.newPage();
  await page.goto(`${site}/`);
  assert.ok((await listPageUrls(context)).includes(`${site}/`));
  const target = await pickPage(context, site);
  assert.equal(target.url(), `${site}/`);
  assert.match(await axText(target, {}), /hello read tools/);
  assert.match(await axText(target, { grep: "READ TOOLS" }), /hello read tools/);
  assert.equal(await axText(target, { grep: "nothing matches this" }), "");
  const box = await boxOf(target, "#q");
  assert.ok(box && box.width > 0 && box.height > 0);
  assert.equal(await boxOf(target, "#hidden"), null);
  assert.ok((await frameLines(target)).some(line => line.includes("/frame")));
  const dom = await domAttrs(target, "#q", ["id", "value", "class"]);
  assert.equal(dom.count, 1);
  assert.deepEqual(dom.nodes[0].attributes, { id: "q", value: "v42", class: "probe" });
  assert.equal(await frontPage(target), `${site}/`);
  await assert.rejects(pickPage(context, "nowhere"), /No page matches/);
});