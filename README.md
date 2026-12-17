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

It needs macOS, Google Chrome and Node 22 or newer.

## Install

```sh
git clone https://github.com/micheldpcarlos/muninn-chrome.git
cd muninn-chrome
npm ci
npm link
```

## Use it

```sh
muninn open example.com              # opens the profile called "default"
muninn open --profile work           # another one, made the first time you open it
muninn list                          # your profiles, and the ones in Chrome you can copy
muninn copy "Profile 1" work         # a Chrome profile by its folder, name or account
muninn close --profile work
```

`open` prints the DevTools address, such as `http://127.0.0.1:9222`, for tools that connect to a
running Chrome. From a script, with the same Playwright API you know:

```js
import { openChrome } from "muninn-chrome";

const { context } = await openChrome("work");
const page = await context.newPage();
await page.goto("https://example.com");
```

Chrome stays open when the script ends. `closeChrome("work")` quits it.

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

## Will sites know it's automated?

Pages find none of the usual signs in the browser itself. Tested with Chrome 159 in December 2026:

| Test page | Result |
|---|---|
| [BrowserScan](https://www.browserscan.net/bot-detection) | Normal |
| [Device and Browser Info](https://deviceandbrowserinfo.com/are_you_a_bot) | "You are human!" |
| [Rebrowser](https://bot-detector.rebrowser.net/) | Nothing detected |
| [Sannysoft](https://bot.sannysoft.com/) | Passed |
| [Incolumitas](https://bot.incolumitas.com/) | Passed, except one old check that any current Chrome fails |
| [CreepJS](https://abrahamjuliot.github.io/creepjs/) | 0% headless, 0% stealth, 25% "like headless" |
| [Device and Browser Info, login form](https://deviceandbrowserinfo.com/are_you_a_bot_interactions) | **"You are a bot!"**, from how the form was filled in |

The last one matters: sites also watch behaviour, and Muninn doesn't imitate a person. Sign in by
hand. Commercial services look at more than these pages do, and nothing here solves captchas. Many
sites don't allow automation, so check their terms. `npm run detectors` runs all but the last again.

## Develop

`npm test` opens real Chrome windows with temporary profiles. `npm run typecheck` checks the types.

MIT licensed. Patchright is Apache 2.0. Not affiliated with Google.
