// Spreadsheet files. A cell that starts with = + - @ could run as a formula, so
// it gets a leading apostrophe. Every cell is quoted.

/** @param {unknown} value */
export function csvCell(value) {
  let s = String(value ?? '').replace(/\u0000/g, '');
  if (/^[\s\uFEFF]*[=+\-@＝＋－＠]/.test(s) || /^[\t\r\n]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/** @param {unknown[][]} rows */
export function toCsv(rows) {
  // The mark at the start makes Excel show ₹ and other letters correctly.
  return '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
