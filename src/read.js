/** Read-only views of a driven page. Each CLI run is one connect-per-read-plus-exit
 * process, so these never hold a session open and never turn Runtime on. */

/** The one page whose URL contains the fragment; ambiguity is an error, not a guess.
 * @param {import("patchright").BrowserContext} context
 * @param {string} fragment
 * @returns {Promise<import("patchright").Page>} */
export async function pickPage(context, fragment) {
  const matches = context.pages().filter(page => page.url().includes(fragment));
  if (matches.length === 1) return matches[0];
  const urls = context.pages().map(page => page.url());
  if (matches.length === 0)
    throw new Error(`No page matches "${fragment}". Open: ${urls.join(", ") || "(none)"}`);
  throw new Error(
    `"${fragment}" matches ${matches.length} pages: ${matches.map(page => page.url()).join(", ")}`,
  );
}

/** @param {import("patchright").BrowserContext} context
 * @returns {Promise<string[]>} */
export async function listPageUrls(context) {
  return context.pages().map(page => page.url());
}

/** @param {import("patchright").Page} page */
export async function frontPage(page) {
  await page.bringToFront();
  return page.url();
}

/** patchright normalizes CDP frames: id/url, and each child wrapped in .frame.
 * @typedef {{ frame: { url?: string, id: string }, childFrames?: FrameNode[] }} FrameNode */

/** The page's accessibility tree as raw CDP nodes.
 * @param {import("patchright").Page} page
 * @returns {Promise<unknown[]>} */
async function axNodes(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Accessibility.enable");
  const { nodes } = /** @type {{ nodes: unknown[] }} */ (await cdp.send("Accessibility.getFullAXTree"));
  await cdp.detach();
  return nodes;
}

/** CDP reports names and roles as value objects, not plain strings.
 * @typedef {{ name?: { value?: unknown }, role?: { value?: string } }} AxNode */

/** @param {import("patchright").Page} page
 * @param {{ grep?: string }} [options] */
export async function axText(page, options = {}) {
  const nodes = /** @type {AxNode[]} */ (await axNodes(page));
  const grep = options.grep?.toLowerCase();
  return nodes
    .map(node => {
      const name = node.name?.value;
      return `${node.role?.value ?? "node"}  ${name == null ? "" : String(name)}`.trimEnd();
    })
    .filter(line => !grep || line.toLowerCase().includes(grep))
    .join("\n");
}

/** @param {import("patchright").Page} page */
export async function axJson(page) {
  return await axNodes(page);
}

/** @typedef {{ x: number, y: number, width: number, height: number }} Box */

/** The first match's box in viewport coordinates, or null when nothing matches
 * or is visible within the default wait.
 * @param {import("patchright").Page} page
 * @param {string} selector
 * @returns {Promise<Box | null>} */
export async function boxOf(page, selector) {
  try {
    const box = await page.locator(selector).first().boundingBox();
    return /** @type {Box | null} */ (box);
  } catch {
    return null;
  }
}

/** The frame tree, indented by nesting.
 * @param {import("patchright").Page} page
 * @returns {Promise<string[]>} */
export async function frameLines(page) {
  const cdp = await page.context().newCDPSession(page);
  const { frameTree } = /** @type {{ frameTree: FrameNode }} */ (
    /** @type {unknown} */ (await cdp.send("Page.getFrameTree"))
  );
  await cdp.detach();
  /** @type {string[]} */
  const lines = [];
  /** @param {FrameNode} node @param {number} depth */
  const walk = (node, depth) => {
    lines.push(`${"  ".repeat(depth)}${node.frame.url ?? "?"}  (${node.frame.id})`);
    for (const child of node.childFrames ?? []) walk(child, depth + 1);
  };
  walk(frameTree, 0);
  return lines;
}

/** Attributes `muninn dom` reports unless `--attr` names others. */
export const DEFAULT_ATTRIBUTES = [
  "id",
  "class",
  "value",
  "type",
  "name",
  "placeholder",
  "href",
  "src",
];

/** Light-DOM attributes of every match, by CDP so hidden inputs are included.
 * @param {import("patchright").Page} page
 * @param {string} selector
 * @param {string[]} attributes
 * @returns {Promise<{ count: number, nodes: { index: number, attributes: Record<string, string> }[] }>} */
export async function domAttrs(page, selector, attributes) {
  const cdp = await page.context().newCDPSession(page);
  const { root } = /** @type {{ root: { nodeId: number } }} */ (
    await cdp.send("DOM.getDocument", { depth: -1 })
  );
  const { nodeIds } = /** @type {{ nodeIds: number[] }} */ (
    await cdp.send("DOM.querySelectorAll", { nodeId: root.nodeId, selector })
  );
  /** @type {{ index: number, attributes: Record<string, string> }[]} */
  const nodes = [];
  for (const nodeId of nodeIds) {
    const { attributes: flat } = /** @type {{ attributes: string[] }} */ (
      await cdp.send("DOM.getAttributes", { nodeId })
    );
    /** @type {Record<string, string>} */
    const attrs = {};
    for (let i = 0; i < flat.length; i += 2) if (attributes.includes(flat[i])) attrs[flat[i]] = flat[i + 1];
    nodes.push({ index: nodes.length, attributes: attrs });
  }
  await cdp.detach();
  return { count: nodes.length, nodes };
}