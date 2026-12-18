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
  try {
    await cdp.send("Accessibility.enable");
    const { nodes } = /** @type {{ nodes: unknown[] }} */ (await cdp.send("Accessibility.getFullAXTree"));
    return nodes;
  } finally {
    await cdp.detach().catch(() => {});
  }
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
    /** @type {unknown} */ (await cdp.send("Page.getFrameTree").finally(() => cdp.detach().catch(() => {})))
  );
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

/** Live `.value`/`.checked` of one matched node, for form controls only.
 * React and friends keep the current value as a JS property, not an attribute,
 * so `DOM.getAttributes` misses it; this reads the property instead. Returns
 * null for a non-element or a node that cannot be resolved.
 * @param {Awaited<ReturnType<import("patchright").BrowserContext["newCDPSession"]>>} cdp
 * @param {number} nodeId
 * @returns {Promise<{ isForm: boolean, isCheckedType: boolean, value: string, checked: boolean } | null>} */
async function liveFormValue(cdp, nodeId) {
  try {
    const { object } = /** @type {{ object?: { objectId?: string } }} */ (
      await cdp.send("DOM.resolveNode", { nodeId })
    );
    if (!object || !object.objectId) return null;
    const { result } = /** @type {{ result?: { value?: unknown } }} */ (
      await cdp.send("Runtime.callFunctionOn", {
        objectId: object.objectId,
        functionDeclaration:
          "function(){return{tag:this.tagName,value:this.value,checked:this.checked,type:this.type};}",
        returnByValue: true,
      })
    );
    const live = /** @type {{ tag?: unknown, value?: unknown, checked?: unknown, type?: unknown } | undefined} */ (
      result && result.value
    );
    if (!live || typeof live.tag !== "string") return null;
    const tag = live.tag.toUpperCase();
    const type = typeof live.type === "string" ? live.type.toLowerCase() : "";
    return {
      isForm: tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT",
      isCheckedType: tag === "INPUT" && (type === "checkbox" || type === "radio"),
      value: typeof live.value === "string" ? live.value : "",
      checked: live.checked === true,
    };
  } catch {
    return null;
  }
}

/** Light-DOM attributes of every match, by CDP so hidden inputs are included.
 * `value` and `checked` are reported as the live property for form controls,
 * because React sets them as properties rather than attributes; every other
 * attribute is the markup attribute.
 * @param {import("patchright").Page} page
 * @param {string} selector
 * @param {string[]} attributes
 * @returns {Promise<{ count: number, nodes: { index: number, attributes: Record<string, string> }[] }>} */
export async function domAttrs(page, selector, attributes) {
  const cdp = await page.context().newCDPSession(page);
  try {
    return await readAttrs(cdp, selector, attributes);
  } finally {
    await cdp.detach().catch(() => {});
  }
}

/** @param {Awaited<ReturnType<import("patchright").BrowserContext["newCDPSession"]>>} cdp
 * @param {string} selector
 * @param {string[]} attributes */
async function readAttrs(cdp, selector, attributes) {
  const { root } = /** @type {{ root: { nodeId: number } }} */ (
    await cdp.send("DOM.getDocument", { depth: -1 })
  );
  const { nodeIds } = /** @type {{ nodeIds: number[] }} */ (
    await cdp.send("DOM.querySelectorAll", { nodeId: root.nodeId, selector })
  );
  const wantsValue = attributes.includes("value");
  const wantsChecked = attributes.includes("checked");
  /** @type {{ index: number, attributes: Record<string, string> }[]} */
  const nodes = [];
  for (const nodeId of nodeIds) {
    const { attributes: flat } = /** @type {{ attributes: string[] }} */ (
      await cdp.send("DOM.getAttributes", { nodeId })
    );
    /** @type {Record<string, string>} */
    const attrs = {};
    for (let i = 0; i < flat.length; i += 2) if (attributes.includes(flat[i])) attrs[flat[i]] = flat[i + 1];
    if (wantsValue || wantsChecked) {
      const live = await liveFormValue(cdp, nodeId);
      if (live) {
        if (wantsValue && live.isForm) attrs.value = live.value;
        if (wantsChecked && live.isCheckedType) attrs.checked = String(live.checked);
      }
    }
    nodes.push({ index: nodes.length, attributes: attrs });
  }
  return { count: nodes.length, nodes };
}