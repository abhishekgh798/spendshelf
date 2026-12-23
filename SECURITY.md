# Security

## Report a problem

Please don't open a public issue for a security problem. Use **Security**, then **Report a vulnerability** in this repository. If that button is missing, write to the email address on Spendshelf's Chrome Web Store page. Never send your real purchase history.

Only the newest version gets fixes.

## The rules, and how each one is checked

`npm run check` runs every check below, except `npm audit`, which runs on GitHub with every change. "Rules" is `scripts/check-rules.mjs`, "unit" is `tests/unit`, and "browser" is `tests/e2e`, which uses the real extension in a real Chrome, with made-up store pages and the internet blocked.

There are two versions. The Chrome Web Store version is the same code without automatic updates: `scripts/editions.mjs` leaves those files and lines out. Rows about automatic updates apply only to the GitHub version.

| Rule | How it is kept | Proof |
|---|---|---|
| No site access at install | Only `activeTab`, `scripting` and `storage`. Steam's site is optional and off by default | Rules: exact permission list. Browser: "installed with no access to any website" |
| A page is read only after a click, or after you connected Steam | `reader.js` runs from the popup's buttons and from `lib/sync.js`, which stops unless Steam is connected and Chrome's access is there. The tab's address is checked before any script runs in it. There are no content scripts | Rules: no `content_scripts`, scripts run from two files only. Browser: "nothing happens by itself before Steam is connected". Store version: "contains nothing that runs by itself" |
| Automatic updates open only your own list pages | The three addresses are fixed in `lib/pages.js`. One background tab at a time, closed again unless you took it to another page. By itself at most once a day, plus at most two updates after you sign in again | Rules: one place opens store tabs. Browser: exact list of opened tabs, "does not run twice on one day", "signing in again", "taken to another page" |
| Automatic updates press only "load more" and "next" | `next.js` is the only file that can press or scroll. It presses only Steam's own two controls, found by their fixed names. A control can't send a form or lead to another page. On the wishlist it scrolls | Rules: page actions only in `next.js`, which is locked to its reviewed text. Browser: links to other pages and buttons in a form are not pressed |
| A cut-off list is not shown as complete | "Nothing more to load" must last five seconds, and then the page is checked once more for a "Load more", a "Next", or places in the wishlist that never showed a game. After an update that was cut off, the whole list is read again | Browser: "a slow list", "a gap is filled", "another address is not followed", "never draws" |
| A page can't block Spendshelf | A page that hangs is given up after 12 seconds, a whole update after 15 minutes | Browser: "a page that hangs" |
| It never signs in | A sign-in page ends the update | Browser: "signed out: it stops" |
| Nothing is read before you agree | The popup shows only "Set up" until then. The background worker checks it too | Browser: "nothing can be read before you agree", "no marks without your agreement" |
| When you read a page yourself, nothing is saved before Save | A preview comes first. "Save today’s price" is the one button that reads and saves in one step | Browser: "preview first, save second" |
| Reading never changes, clicks or scrolls a page | The reader works on copies and returns text | Rules: no page actions in the reader. Browser: the page's HTML is the same before and after |
| Nothing is sent | `connect-src 'none'`, no network code, no server | Rules: no network functions. Browser: every request stays inside the extension, and a network request is blocked by the policy |
| No payment methods, balances, account names or gift recipients are saved | The reader picks named parts of the page and removes the payment part first. If it is missing from the whole list, nothing is read | Browser: made-up private words on the page never reach storage |
| Order numbers are not kept | Only a SHA-256 fingerprint, to avoid saving a purchase twice | Unit: "order numbers are never kept" |
| Page text is never run as code | Text only, no HTML; strict page policy; no `eval`; no code from other places | Rules. Browser: hostile game names stay plain text |
| No messages to forge | No part of the extension listens for messages | Rules: no message functions |
| Store pages can't open your library | Storage is closed to scripts in web pages | Browser: "they cannot open the library" |
| Backup files are not trusted | Every field is checked and rebuilt; size and row limits; unknown fields dropped | Unit: hostile imports. Browser: a bad file changes nothing |
| Spreadsheets don't run formulas from game names | Risky first characters are neutralised | Unit: "spreadsheet formulas are neutralised" |
| A failure never wipes data | One change at a time; damaged, full or newer data is left alone | Browser: "two windows saving at once", "a full library", "a damaged library", "newer version" |
| Delete really deletes | Storage is cleared, and a window left open can't write again | Browser: "everything is gone", "a window left open" |
| Few, locked packages | None in the extension. Three for development, each locked to one version | Rules. `npm audit` on GitHub |
| No private data in this repository | All test data is invented | Rules: scans every file and the whole history |

## What it does not protect against

- **Someone who can use your computer or Chrome profile.** Your library is encrypted on disk, but the key is saved next to it. The encryption keeps the text out of plain sight. It is not a password.
- **Guessing order numbers.** Someone with your data and a lot of computing power might work out a short order number from its fingerprint.
- **Other extensions or programs** that you allowed to read your pages or files.
- **Exported files.** They are plain text.
- **Store rules.** Steam's agreement does not allow scripts or bots. Valve could restrict or close an account. **Automatic updates raise this risk**, because they run by themselves. They are off until you connect Steam and accept that, and the Chrome Web Store version does not have them. Reading only on a click is lower risk, not no risk.

## Not verified

- Almost all tests use made-up pages, built from public descriptions of Steam's layout. Automatic updates were also tried on one real Steam account with version 1.1.0, where the yearly totals agreed with a separate list.
- An update tab that Chrome brings back after a restart is not closed.
- Chrome's own permission question can't be pressed by a program. Automatic updates and warnings were tested with a test copy that already had the access, so granting and taking back the access in the shipped version still needs a check by hand.
- Store words in languages other than English come from general knowledge. Unknown words are listed as "not read". A wallet top-up is recognised by the sign of the wallet change; if a store ever left that sign out in another language, the top-up could count as spending.
- Screen readers were not tried. Names of controls, contrast and keyboard use were tested.

Two separate automated reviews, one of security and one of Chrome Web Store policy, were done before version 1.0.0, and their findings were fixed. Automatic updates came in 1.1.0. Two new reviews of them found problems, which were fixed in 1.1.1. Version 1.2.0 removed Epic and split Spendshelf into two versions. Two more reviews of it found lists that could be called complete too early, a mark that stayed after warnings were turned off, and unclear texts. Those were fixed and tested, but the fixes were not reviewed again. No outside company has audited Spendshelf.
