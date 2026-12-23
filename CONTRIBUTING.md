# Contributing

## Report a page that is not read correctly

1. In the Spendshelf window, press **Copy details for a bug report**.
2. Open an issue and paste it. Say which page and language it was.

**Never post your real purchase history, order numbers, account name, or screenshots of them.** Issues are public.

## Change the code

- Keep it small. There are no libraries in the extension, and it should stay that way.
- These rules are not up for change in a normal pull request: no new permissions, no network requests, no reading without a click unless the person connected Steam, nothing pressed except "load more" and "next", nothing added to a store's page, no page text used as HTML.
- Every new page layout, currency, language or date format needs a test with made-up data in `tests/`.
- When something is unclear, leave the row out and say so. Never guess a number.
- If you change `extension/privacy.html` or `extension/help.html`, run `npm run docs`.
- Automatic updates must stay out of the Chrome Web Store version. `scripts/editions.mjs` explains the marks in the code that keep them apart.
- Run `npm run check` before you send the change.

By sending a change you agree to publish it under GPL-3.0.
