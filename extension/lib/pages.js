// Which store page is this? Only the address is looked at here.

/** @typedef {'steam'} Store a store Spendshelf reads */
/** @typedef {Store | 'epic'} SavedStore Versions before 1.2 also read Epic. What they saved is still shown and counted. */
/** @typedef {'steam-history' | 'steam-licenses' | 'steam-wishlist' | 'steam-game'} PageKind */
/** @typedef {{ kind: PageKind, store: Store, key?: string, slug?: string }} Page */

export const STORE_NAMES = /** @type {Record<SavedStore, string>} */ ({ steam: 'Steam', epic: 'Epic' });

/** Sites the optional warnings ask for. Nothing is asked at install. */
export const WARN_SITES = /** @type {Record<Store, string>} */ ({
  steam: 'https://store.steampowered.com/*',
});

// full-only {
/** Sites automatic updates ask for. Nothing is asked at install. */
export const SYNC_SITES = /** @type {Record<Store, string[]>} */ ({
  steam: ['https://store.steampowered.com/*'],
});
// full-only }

export const GUIDE = /** @type {{ kind: PageKind, title: string, url: string, tip: string }[]} */ ([
  { kind: 'steam-history', title: 'Steam purchase history', url: 'https://store.steampowered.com/account/history/', tip: 'Press “Load more transactions” until it disappears, then read the page.' },
  { kind: 'steam-licenses', title: 'Steam licenses', url: 'https://store.steampowered.com/account/licenses/', tip: 'Adds free games, gifts and keys. If the list has several pages, read each one.' },
  { kind: 'steam-wishlist', title: 'Steam wishlist', url: 'https://store.steampowered.com/wishlist/', tip: 'Steam only shows part of a long wishlist at once. Scroll down and read again to add more.' },
]);

/** @param {PageKind} kind */
export const pageTitle = (kind) => GUIDE.find((g) => g.kind === kind)?.title ?? 'Steam game page';

/** @param {string | undefined} address @returns {Page | null} */
export function detect(address) {
  /** @type {URL} */
  let url;
  try { url = new URL(address ?? ''); } catch { return null; }
  if (url.protocol !== 'https:' || url.port) return null;
  const path = url.pathname.replace(/\/{2,}/g, '/');

  if (url.hostname === 'store.steampowered.com') {
    if (/^\/account\/history\/?$/.test(path)) return { kind: 'steam-history', store: 'steam' };
    if (/^\/account\/licenses\/?$/.test(path)) return { kind: 'steam-licenses', store: 'steam' };
    if (/^\/wishlist(\/|$)/.test(path)) return { kind: 'steam-wishlist', store: 'steam' };
    const game = path.match(/^\/(app|sub|bundle)\/(\d{1,10})(?:\/([^/]*))?\/?$/);
    if (game) return { kind: 'steam-game', store: 'steam', key: `${game[1]}:${game[2]}`, slug: decode(game[3]) };
    return null;
  }
  return null;
}

/** @param {string} [s] */
function decode(s) {
  try { return decodeURIComponent(s ?? ''); } catch { return s ?? ''; }
}

/** The sign-in page a store sends you to when you are signed out. @param {string | undefined} address @returns {Store | null} */
export function signInPage(address) {
  try {
    const url = new URL(address ?? '');
    if (url.hostname === 'store.steampowered.com' && /^\/login(\/|$)/.test(url.pathname)) return 'steam';
  } catch { /* not an address */ }
  return null;
}

/**
 * The game's name, from the page address and tab title only.
 * @param {Page} page
 * @param {string} [title]
 */
export function nameFromTab(page, title = '') {
  if (page.kind === 'steam-game') {
    const english = title.trim().match(/^(?:Save \d+% on )?(.+) on Steam$/);
    if (english) return english[1];
    return (page.slug ?? '').replace(/_+/g, ' ').trim();
  }
  return '';
}

/** Rebuilt from the saved id, so a stored link can only point to a store page. @param {SavedStore} store @param {string} key */
export function gameUrl(store, key) {
  const steam = key.match(/^(app|sub|bundle):(\d{1,10})$/);
  if (store === 'steam' && steam) return `https://store.steampowered.com/${steam[1]}/${steam[2]}/`;
  return '';
}
