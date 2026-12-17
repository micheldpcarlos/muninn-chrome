import { constants } from "node:fs";
import { cp, mkdir, readdir, readFile, readlink, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const home = () => process.env.MUNINN_HOME ?? join(homedir(), ".muninn");
const chromeData = () =>
  process.env.CHROME_USER_DATA ?? join(homedir(), "Library/Application Support/Google/Chrome");

// A list of what to take rather than what to leave, so a new Chrome version can't add a secret to it.
const COPIED = [
  "Bookmarks",
  "Cookies",
  "Device Bound Sessions",
  "Extension Cookies",
  "Extension Rules",
  "Extension Scripts",
  "Extension State",
  "Extensions",
  "Favicons",
  "File System",
  "History",
  "IndexedDB",
  "Local Extension Settings",
  "Local Storage",
  "Managed Extension Settings",
  "Network",
  "Preferences",
  "Secure Preferences",
  "Service Worker",
  "Storage",
  "Sync Extension Settings",
  "Top Sites",
  "TransportSecurity",
  "Visited Links",
  "WebStorage",
];
const PASSWORDS = ["Login Data", "Login Data For Account"];
const CACHES = new Set(["CacheStorage", "ScriptCache"]);

/** @param {unknown} error */
const isMissing = error => /** @type {NodeJS.ErrnoException} */ (error).code === "ENOENT";

/** @param {string} path */
const exists = path =>
  stat(path).then(
    () => true,
    error => {
      if (isMissing(error)) return false;
      throw error;
    },
  );

/** @param {string} name */
export function profilePath(name) {
  if (!/^\w[\w-]*$/.test(name)) throw new Error(`"${name}" can't be a profile name, use letters, digits, - and _`);
  return join(home(), name);
}

/** Makes the folder for a profile if needed, readable only by you because it holds your logins.
 * @param {string} name */
export async function prepareProfile(name) {
  const folder = profilePath(name);
  const isNew = !(await exists(folder));
  await mkdir(folder, { recursive: true, mode: 0o700 });
  return { folder, isNew };
}

/** Chrome adds its built-in extension some seconds after a profile first opens. Sites can tell
 * it's missing, so this waits for it, but not forever because it needs the internet.
 * @param {string} folder */
export async function settle(folder) {
  const extension = join(folder, "Default/Extensions/ghbmnnjooekpmoecnnnilnnbdlolhkhi");
  for (let i = 0; i < 60 && !(await exists(extension)); i++) await sleep(500);
}

/** The profiles made by this tool. */
export async function listProfiles() {
  try {
    const entries = await readdir(home(), { withFileTypes: true });
    return entries.filter(entry => entry.isDirectory() && !entry.name.startsWith(".")).map(entry => entry.name);
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
}

/** The profiles in your everyday Chrome.
 * @returns {Promise<{ folder: string, name: string, account: string }[]>} */
export async function listChromeProfiles() {
  let state;
  try {
    state = JSON.parse(await readFile(join(chromeData(), "Local State"), "utf8"));
  } catch (error) {
    if (isMissing(error)) throw new Error(`No Chrome profiles in ${chromeData()}`);
    throw error;
  }
  return Object.entries(state.profile?.info_cache ?? {}).map(([folder, info]) => ({
    folder,
    name: info.name ?? folder,
    account: info.user_name ?? "",
  }));
}

/** Chrome's lock is a link to "<computer>-<pid>". It stays behind after a crash. */
async function chromeIsOpen() {
  try {
    const pid = Number((await readlink(join(chromeData(), "SingletonLock"))).split("-").at(-1));
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === "EPERM") return true;
    return false;
  }
}

/**
 * Copies one of your everyday Chrome profiles into a new one. Yours is only read.
 * @param {string} from its name in Chrome, its folder or its account
 * @param {string} to
 * @param {{ passwords?: boolean }} [options]
 */
export async function copyProfile(from, to, { passwords = false } = {}) {
  const target = profilePath(to);
  if (await exists(target)) throw new Error(`"${to}" already exists, choose another name or delete ${target}`);

  const profiles = await listChromeProfiles();
  const byFolder = profiles.filter(profile => profile.folder === from);
  const matches = byFolder.length ? byFolder : profiles.filter(({ name, account }) => [name, account].includes(from));
  if (!matches.length) throw new Error(`Chrome has no profile "${from}", see: muninn list`);
  if (matches.length > 1) {
    throw new Error(`Several profiles are called "${from}", use a folder: ${matches.map(m => m.folder).join(", ")}`);
  }
  if (await chromeIsOpen()) throw new Error("Quit Chrome first, its files can't be copied safely while it's open");

  const source = join(chromeData(), matches[0].folder);
  const wanted = new Set(passwords ? [...COPIED, ...PASSWORDS] : COPIED);
  // Copied under a hidden name first, so a copy that fails halfway never looks like a profile.
  const partial = join(home(), `.${to}.partial`);
  await rm(partial, { recursive: true, force: true });
  await mkdir(join(partial, "Default"), { recursive: true, mode: 0o700 });
  try {
    for (const entry of await readdir(source)) {
      if (!wanted.has(entry.replace(/-(journal|wal|shm)$/, ""))) continue;
      await cp(join(source, entry), join(partial, "Default", entry), {
        recursive: true,
        mode: constants.COPYFILE_FICLONE,
        filter: path => !CACHES.has(path.slice(path.lastIndexOf("/") + 1)),
      });
    }
    await rename(partial, target);
  } catch (error) {
    await rm(partial, { recursive: true, force: true });
    throw error;
  }
  return target;
}
