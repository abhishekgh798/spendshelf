# Spendshelf

A Chrome extension that shows the games you own on Steam, what you spent, and whether you already own a game before you buy it again.

**Your data stays on your computer.** No account, no server, no analytics.

![The overview: each year is a shelf, and a thicker spine cost more](docs/overview.png)

*The games in this picture are made up.*

## What it does

- Adds up what you spent, by year. Refunds are taken off. Wallet top-ups are not counted twice. Different currencies are never added together.
- Tells you if you already own a game: search the library, or click the Spendshelf icon on a Steam game page.
- Optional: marks its toolbar icon by itself when you open a game you own. This is off until you turn it on.
- Keeps the prices of your wishlist games from the days you read them, with the lowest one you have seen.
- Exports to CSV and JSON, imports a backup, and deletes everything with one button.

## Two versions

Both are made from the code in this repository, and both save everything on your computer only.

| | Chrome Web Store version | GitHub version |
|---|---|---|
| Reads a list when you open it and click | Yes | Yes |
| Opens and reads your lists by itself, at most once a day | No, that code is left out | Only after you press **Connect Steam** and accept the risk |
| Risk under Steam's rules | Lower, not zero | Higher |
| Privacy policy | [docs/privacy.html](docs/privacy.html) | [docs/privacy-github.html](docs/privacy-github.html) |

Neither version ever signs in for you.

**Why only Steam?** Earlier versions, never published, also read Epic. Epic's terms don't allow bots, so it was taken out. GOG's agreement also bans scripts and extraction tools. Steam's agreement has a similar rule, see "Known limits".

## Install

**From the Chrome Web Store:** not published yet. The link will be added here.

**From this repository** (Chrome 120 or newer):

1. Download `spendshelf-<version>.zip` (not the one with `store` in its name) from [Releases](../../releases) and extract it to a folder you will keep. If there is no release yet, choose **Code**, then **Download ZIP**, and use the `extension` folder inside it.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the folder that contains `manifest.json`.
5. Click the puzzle piece in the toolbar, then the pin next to Spendshelf.

## Use

1. Click the Spendshelf icon and choose **Set up**. Read what it does, then agree.
2. In the dashboard, press **Connect Steam**. Chrome asks you to allow the site.
3. That's all. Be signed in to Steam in the same browser.

In the Chrome Web Store version, or to stay in full control, open a list page yourself, click the Spendshelf icon, **Read this page**, then **Save**.

## Update

- **Web Store version:** Chrome updates it by itself.
- **Version from this repository:** replace the files in the same folder with the new ones, open `chrome://extensions`, and press the reload arrow on Spendshelf. Your data stays. To be safe, export a backup in Settings first.

## Remove

Right-click the Spendshelf icon and choose **Remove from Chrome**. This also deletes everything it saved, so export a backup first if you want to keep it.

## Known limits

- **Almost all tests use made-up pages with Steam's layout.** Automatic updates were also tried on one real Steam account, with version 1.1.0. If your list is not read correctly, please report it with **Copy details for a bug report**. That text has no games or prices.
- If Steam's "Next" button on the licenses page is of a kind that Chrome doesn't let extensions press, automatic updates read only part of that list. Spendshelf then says that older items may be missing.
- Steam can change its pages at any time. Spendshelf then says that it can't find the list, and leaves your saved data alone.
- Spendshelf's own screens are in English. It understands store pages in many languages, but only English was checked against public examples. Rows it does not understand are listed as "not read". Switching the store's page to English helps.
- Steam's agreement does not allow scripts or bots. Valve has not approved Spendshelf, and it can restrict or close an account. Automatic updates make this risk higher than reading a page yourself.

## Privacy and security

Read the privacy policy of your version above, and [SECURITY.md](SECURITY.md), which shows how each safety rule is checked.

## For developers

There is no build step. Chrome runs the files in `extension/` as they are, with no third-party code.

You need [Node.js](https://nodejs.org) 22 or newer.

```
npm ci
npx puppeteer browsers install chrome
npm run check
```

| Command | What it does |
|---|---|
| `npm run types` | Checks the code's types |
| `npm run rules` | Checks permissions and safety rules, and looks for private data in the files and history |
| `npm test` | Tests the rules for money, dates, names and files |
| `npm run test:browser` | Tests the GitHub version in a real Chrome, on made-up pages, with the internet blocked |
| `npm run test:store` | Builds the Chrome Web Store version in `dist/store` and tests it the same way |
| `npm run docs` | Copies the privacy and help pages to `docs/` |
| `npm run zip` | Makes both ZIPs. The same files always give the same ZIP |

See [CONTRIBUTING.md](CONTRIBUTING.md) before you send a change.

## Licence

[GPL-3.0](LICENSE). You may use, share and change it. If you share a changed version, you must share its code under the same licence.

Spendshelf is not affiliated with or endorsed by Valve. Steam is a trademark of Valve Corporation.
