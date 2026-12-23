// Comparing game names. Only strong matches lead to a warning.

const ROMAN = /** @type {Record<string, string>} */ ({ ii: '2', iii: '3', iv: '4', vi: '6', vii: '7', viii: '8', ix: '9', xi: '11', xii: '12', xiii: '13', xiv: '14', xv: '15', xvi: '16' });

/** How stores name the same game in a licence list. Removing these does not change the game. */
const PACKAGING = [
  /\s*[-–—:]?\s*limited free promotional package.*$/i,
  /\s*[-–—:]?\s*free on demand.*$/i,
  /\s*[-–—:]?\s*steam store and retail key$/i,
  /\s*[-–—(]+\s*(?:retail|row|ww|worldwide|eu|na|ru|cis|steam|free|promo)\s*\)?$/i,
  /^bundle:\s*/i,
];

/** Extra things that are not the game itself. */
const EXTRA = /\b(demo|playtest|soundtrack|ost|original score|art\s?book|season pass|expansion pass|dlc|add-?on|test server|dedicated server|closed beta|open beta|beta|public test|sdk|authoring tools|wallpapers?|skin pack|bonus content|supporter pack|cosmetic pack|upgrade)\b/i;

const EDITION = /\s*[-–—:(]*\s*(?:(?:the\s+)?(?:digital|game of the year|goty|deluxe|super deluxe|ultimate|definitive|complete|premium|gold|special|enhanced|legendary|collector'?s|director'?s cut|anniversary|standard|launch|royal|final|day one)\s*)+(?:edition|collection|version|cut|bundle)?\s*\)?$/i;
const REMAKE = /\s*[-–—:(]*\s*(?:remastered|remaster|remake|hd|redux|reloaded|classic|vr)\s*\)?$/i;
const STANDARD = /\s*[-–—:(]*\s*standard edition\s*\)?$/i;

/** Letters and numbers only, so symbols, spacing and case do not matter. @param {string} name */
export function norm(name) {
  const clean = String(name ?? '').replace(/[™®©]/g, '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’`]/g, '').trim();
  // "N++" and "N+" are different games, and a name made only of symbols is still a name.
  return clean.replace(/(?<=[\p{L}\p{N}+])\+(?=[^\p{L}\p{N}]|$)/gu, 'plus').split(/[^\p{L}\p{N}]+/u).filter((w) => w && w !== 'and').map((w) => (Object.hasOwn(ROMAN, w) ? ROMAN[w] : w)).join('') || clean;
}

/** @param {string} name */
export function tidy(name) {
  let s = String(name ?? '').replace(/[™®©]/g, '').replace(/\s+/g, ' ').trim();
  for (const p of PACKAGING) s = s.replace(p, '').trim() || s;
  return s.replace(STANDARD, '').trim() || s;
}

/** @param {string} name */
export const isExtra = (name) => EXTRA.test(String(name ?? ''));

/** @typedef {{ full: string, base: string, extra: boolean }} NameKey */

/** @param {string} name @returns {NameKey} */
export function nameKey(name) {
  const t = tidy(name);
  // Steam leaves "+" out of its page addresses, so with and without it is a possible match.
  let base = t.split(/\s\+\s/)[0].replace(/\++/g, ' ').trim();
  for (let i = 0; i < 3; i++) {
    const next = base.replace(EDITION, '').replace(REMAKE, '').trim();
    if (!next || next === base) break;
    base = next;
  }
  return { full: norm(t), base: norm(base) || norm(t), extra: isExtra(t) };
}

/**
 * @param {NameKey} a
 * @param {NameKey} b
 * @returns {'same' | 'maybe' | null}
 */
export function compareNames(a, b) {
  if (!a.full || !b.full || a.extra !== b.extra) return null;
  if (a.full === b.full) return 'same';
  if (a.extra) return null;
  return a.base === b.base ? 'maybe' : null;
}
