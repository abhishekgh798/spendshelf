// The duplicate check for one tab. It looks at the address and title only.

import { detect, nameFromTab, STORE_NAMES } from './pages.js';
import { games, findOwned } from './library.js';

/**
 * @param {{ url?: string, title?: string }} tab
 * @param {import('./store.js').Data} data
 */
export function checkTab(tab, data) {
  const page = detect(tab.url);
  if (!page || page.kind !== 'steam-game') return null;
  const name = nameFromTab(page, tab.title);
  return { page, name, hits: name ? findOwned(name, games(data.purchases, data.owned), data.rules) : [] };
}

/** @param {{ game: import('./library.js').Game, level: 'same' | 'maybe' }[]} hits */
export function headline(hits) {
  const sure = hits.filter((x) => x.level === 'same');
  if (sure.length) return `You own this on ${[...new Set(sure.map((x) => STORE_NAMES[x.game.store]))].join(' and ')}`;
  return 'You may own this. Check the edition';
}
