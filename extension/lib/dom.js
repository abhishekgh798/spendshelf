// Builds page elements. Text always goes in as text, never as HTML.

/**
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {Record<string, any>} [props] `on…` adds a listener; other names set an attribute
 * @param {...(Node | string | null | undefined | false)} kids
 * @returns {HTMLElementTagNameMap[K]}
 */
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...kids.filter((x) => x !== null && x !== undefined && x !== false).map((x) => /** @type {Node | string} */ (x)));
  return el;
}

/** @param {string} selector @param {ParentNode} [root] @returns {HTMLElement} */
export function $(selector, root = document) {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLElement)) throw new Error(`Missing ${selector}`);
  return el;
}

/** @param {'warn' | 'good' | 'bad' | 'plain'} look @param {string} title @param {...(Node | string | null | false)} kids */
export const note = (look, title, ...kids) => h('div', { class: `note ${look}` }, h('b', {}, title), ...kids);

/** @param {string} text @param {(e: Event) => void} onclick @param {string} [look] */
export const button = (text, onclick, look = '') => h('button', { type: 'button', class: `btn ${look}`.trim(), onclick }, text);

/** @param {number} n @param {string} one @param {string} [many] */
export const count = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;
