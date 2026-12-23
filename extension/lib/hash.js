/**
 * A fingerprint (SHA-256, first 128 bits). It keeps order numbers out of sight, but a short
 * number could still be found by trying very many of them, so it is not a strong secret.
 * @param {string} text
 */
export async function fingerprint(text) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...bytes.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
