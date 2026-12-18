<p align="center"><img src="docs/logo.svg" width="160" alt="Muninn, a raven in front of the sun"></p>
<h1 align="center">Muninn</h1>
<p align="center">Your own Chrome, with a profile that remembers, for agents and scripts to drive.</p>

Odin's raven Muninn, whose name is usually read as *memory*, flies out over the world each day and
comes back with what it has seen. This one opens regular Google Chrome with a profile that stays, so
you sign in by hand once and your scripts find you signed in from then on.

- **Profiles that stay.** Each has its own folder and can be open alongside the others and your everyday Chrome.
- **Copy one you already have.** Bring over the logins, bookmarks, history and extensions of a Chrome profile.
- **A regular, visible Chrome.** Driven with [Patchright](https://github.com/Kaliiiiiiiiii-Vinyzu/patchright),
  a patched Playwright, pinned to the exact version that was reviewed (1.66.0).

## Install

You need a Mac with Google Chrome, Git and Node 22 or newer. `node --version` shows yours; with
[Homebrew](https://brew.sh), `brew install node` gets it.

```sh
git clone https://github.com/micheldpcarlos/muninn-chrome.git
cd muninn-chrome
npm ci
npm link
```

`npm link` adds the `muninn` command. If it fails with `EACCES`, run `sudo npm link`. Keep the
folder, because the command runs from it.

To update later, run `git pull && npm ci` in that folder, then close and reopen your profiles.

## Start

1. Run `muninn open --profile work`. Chrome opens with an empty profile called "work", and the
   terminal prints its DevTools address.
2. The first time, wait about 30 seconds. Chrome is still adding its built-in extension, and some
   sites notice when it's missing.
3. Sign in by hand to the sites you need. The profile remembers them.
4. When you're done, run `muninn close --profile work`. Open it again with the same command as before.

## Commands

```sh
muninn open example.com              # opens the profile called "default"
muninn open --profile work           # another one, made the first time you open it
muninn list                          # your profiles, and the ones in Chrome you can copy
muninn copy "Profile 1" work         # a Chrome profile by its folder, name or account
muninn close --profile work
muninn pages                         # URLs of the open pages, to pick one by fragment
muninn front "example.com"           # bring that page to the front
muninn ax "example.com" --grep "Storage"  # visible text and roles, filtered
muninn box "example.com" "textarea"  # a control's box, for aiming clicks
muninn frames "example.com"          # the frame tree
muninn dom "example.com" "input" --attr id,value  # light-DOM attributes, live value
```

The read commands only read, and only a profile that's already open (they never start
Chrome): each one opens the connection, reads, and exits, so it leaves no session behind
and doesn't turn the page's runtime on. It picks the page
whose URL contains the fragment, and a fragment matching none or several pages is an
error rather than a guess. Writes stay outside: drive the page with your UI tool or a
script.

`open` prints the DevTools address, such as `http://127.0.0.1:9222`, for tools that connect to a
running Chrome. From a script, with the same Playwright API you know:

```js
import { openChrome } from "muninn-chrome";

const { context } = await openChrome("work");
const page = await context.newPage();
await page.goto("https://example.com");
```

The window opens filling the screen, and Chrome stays open when the script ends. `closeChrome("work")` quits it.

## Copying a profile

Quit Chrome first, because its files can't be copied safely while it's open. Your own profile is only
read, never changed, and later changes to one don't reach the other.

Saved passwords, cards and sync are left out. `--with-passwords` adds the passwords. Some sites,
Google among them, may ask you to sign in again. Extensions come with their data, so remove any the
agent shouldn't reach, such as a password manager or a wallet.

## Keep it safe

**Any program on your Mac can control an open profile through its DevTools address, without a
password.** Other computers can't. Only sign in to what the agent needs, keep banking and your main
email out, and close the profile when you're done. Profiles live in `~/.muninn`; delete a folder
there to remove one.

## When it runs slow or stale

**Check the architecture first.** On Apple Silicon Chrome should run ARM64. After a crash and
auto-restart the new browser process can inherit Rosetta from its parent and run translated
(X86-64); every page then runs through translation and a few tabs are enough to saturate the
cores. Check with `sample <main pid> 1 | grep 'Code Type'`, the main pid being the `MacOS/Google
Chrome` process with the profile's `--user-data-dir`. Translated means: `pkill -f
'user-data-dir=<profile dir>'` and `muninn open --profile <name>` again; clean launches come up
native.

**Opening from the Dock can come up translated even after a clean fix.** launchd starts the
wrapper's shell translated, and that Rosetta state is inherited down the whole chain: an arm64
node still spawns the universal Chrome binary in its x86-64 slice. `launch()` therefore spawns
Chrome through `/usr/bin/arch -arm64` on Apple Silicon, which pins the slice whoever launched it.
The wrapper leaves one line per launch in `/tmp/chrome-muninn-launch.log`; a translated shell
shows up there as `zsh=i386` next to the arm64 node.

**A CDP timeout means saturation, not a broken port.** `connectOverCDP: Timeout` on open or close
happens when renderers are too busy to answer the DevTools handshake. Don't retry; hard-kill as
above and relaunch. A crash-restart also leaves a stale `devtools.json`; the next `muninn open`
adopts the live browser and rewrites it, which is why repeat launches join instead of failing.

**A hot `Extension:` row with no folder on disk is a ghost.** If Chrome's Task Manager shows an
`Extension: <name>` row eating about one core but `<profile>/Default/Extensions` has no such
directory, the registration lives only in the running browser's memory — usually its folder was
deleted while Chrome was running. It spins its own service worker and injects a loop into every tab
renderer, so the machine feels slow with quiet-looking tabs. The pkill-and-relaunch above clears it.
Note a pkill restart does not always restore the tabs; reopen them from History or by URL.

**Measure CPU by time deltas, not percentages.** `ps` `%CPU` is a lifetime average and the Task
Manager column has disagreed with both here. Take two `ps -axo pid,time,command` snapshots a few
seconds apart and diff the accumulated CPU time; that is the only instantaneous figure to trust.

## Will sites know it's automated?

Pages find none of the usual signs **in the browser**. They can still tell **from behaviour**, as the
last test shows. Tested with Chrome 159 in December 2026:

<table>
<tr>
<td width="50%" valign="top"><b><a href="https://www.browserscan.net/bot-detection">BrowserScan</a></b><br><b>✅ Normal</b><br><br>Looks for leftovers of tools like Selenium and Puppeteer, signs of DevTools being used to control the browser, and browser details that were tampered with.</td>
<td><img src="docs/detectors/browserscan.png" alt="BrowserScan: Normal"></td>
</tr>
<tr>
<td width="50%" valign="top"><b><a href="https://deviceandbrowserinfo.com/are_you_a_bot">Device and Browser Info</a></b><br><b>✅ You are human!</b><br><br>Compares what the browser says about itself in different places, such as the page, frames, workers and graphics, and looks for automation flags and headless Chrome.</td>
<td><img src="docs/detectors/deviceandbrowserinfo.png" alt="Device and Browser Info: You are human!"></td>
</tr>
<tr>
<td width="50%" valign="top"><b><a href="https://bot-detector.rebrowser.net/">Rebrowser</a></b><br><b>✅ Nothing detected</b><br><br>Aims at Playwright and Puppeteer: the DevTools commands they send, the scripts they add to a page and their default window size. White rows only run when a script triggers them, see <a href="#what-a-script-should-avoid">below</a>.</td>
<td><img src="docs/detectors/rebrowser.png" alt="Rebrowser: Nothing detected"></td>
</tr>
<tr>
<td width="50%" valign="top"><b><a href="https://bot.sannysoft.com/">Sannysoft</a></b><br><b>✅ Passed</b><br><br>The classic checks for headless Chrome: the <code>webdriver</code> flag, plugins, languages, permissions and graphics.</td>
<td><img src="docs/detectors/sannysoft.png" alt="Sannysoft: Passed"></td>
</tr>
<tr>
<td width="50%" valign="top"><b><a href="https://bot.incolumitas.com/">Incolumitas</a></b><br><b>✅ Passed</b><br><br>Looks for contradictions between the page and its workers, and for stealth plugins. One of its older checks, <code>WEBDRIVER</code>, fails, as it does in a Chrome nobody is controlling.</td>
<td><img src="docs/detectors/incolumitas.png" alt="Incolumitas: Passed"></td>
</tr>
<tr>
<td width="50%" valign="top"><b><a href="https://abrahamjuliot.github.io/creepjs/">CreepJS</a></b><br><b>✅ 0% headless, 0% stealth</b><br><br>Looks for browsers that lie about themselves. "Like headless" counts weak hints that ordinary browsers can share, and went from 25% to 38% between runs.</td>
<td><img src="docs/detectors/creepjs.png" alt="CreepJS: 0% headless, 0% stealth"></td>
</tr>
<tr>
<td width="50%" valign="top"><b><a href="https://fingerprint-scan.com/">Fingerprint Scan</a></b><br><b>✅ 0/100, looks like a person</b><br><br>Checks whether the hardware, browser and network details fit together, and looks for automation tools. Lower is better. A brand-new profile scores 15 for its first few seconds, until Chrome has added its built-in extension. Plain Chrome does the same.</td>
<td><img src="docs/detectors/fingerprint-scan.png" alt="Fingerprint Scan: 0/100, looks like a person"></td>
</tr>
<tr>
<td width="50%" valign="top"><b><a href="https://deviceandbrowserinfo.com/are_you_a_bot_interactions">Login form</a></b><br><b>❌ You are a bot!</b><br><br>Watches <em>how</em> the form is filled in: mouse movement, typing rhythm and clicks. A script did it here, and was caught by its behaviour. The browser checks on the same page all passed.</td>
<td><img src="docs/detectors/login-form.png" alt="Login form: You are a bot!"></td>
</tr>
</table>

Commercial services look at more than these pages do, including your network and past visits.
`npm run detectors` runs all but the last again.

### What a script should avoid

Reading a page with `page.evaluate` stays hidden, because it runs apart from the page's own code. We
triggered Rebrowser's white rows to check, and two things do give a script away:

- `page.evaluate(fn, arg, { isolatedContext: false })`, which runs among the page's own code.
- `page.exposeFunction()`, which adds a function the page can find.

### Behaviour isn't covered

Muninn takes care of the browser, not of how it's used. Clicks and typing sent by a script are too
quick and too regular, and it makes no attempt to hide that. For steps where it matters:

- **Sign in by hand.** The profile remembers it, so this is usually needed only once.
- **Work the window from outside**, with a Mac automation tool such as
  [Peekaboo](https://github.com/openclaw/Peekaboo), which sees the screen and clicks and types in apps.
  How natural that looks is up to the tool and how you use it. We haven't tested it against these pages.

Nothing here solves captchas. Many sites don't allow automation, so check their terms.

## Develop

`npm test` opens real Chrome windows with temporary profiles. `npm run typecheck` checks the types.

MIT licensed. Patchright is Apache 2.0. Not affiliated with Google.
