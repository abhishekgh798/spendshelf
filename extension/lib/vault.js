// The library is saved encrypted (AES-GCM, 256 bits). The key is saved next to it
// on the same computer, so this keeps the text out of plain sight in Chrome's files.
// It does not stop someone who can use your Chrome profile.

/** @param {Uint8Array} bytes */
function toText(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
/** @param {string} text */
const toBytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
/** @param {string} key @param {'encrypt' | 'decrypt'} use */
const open = (key, use) => crypto.subtle.importKey('raw', toBytes(key), 'AES-GCM', false, [use]);

export const newKey = () => toText(crypto.getRandomValues(new Uint8Array(32)));

/** @param {unknown} value @param {string} key @returns {Promise<string>} */
export async function seal(value, key) {
  const iv = crypto.getRandomValues(new Uint8Array(12)); // a fresh one every time
  const locked = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await open(key, 'encrypt'), new TextEncoder().encode(JSON.stringify(value)));
  return `${toText(iv)}.${toText(new Uint8Array(locked))}`;
}

/** Fails if the text was changed or the key is wrong. @param {string} sealed @param {string} key @returns {Promise<any>} */
export async function unseal(sealed, key) {
  const [iv, locked] = sealed.split('.');
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: toBytes(iv) }, await open(key, 'decrypt'), toBytes(locked))));
}
