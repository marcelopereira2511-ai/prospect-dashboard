// CSV for Excel in Portuguese: ";" between columns, UTF-8 with BOM (accents open correctly),
// and protection against formula injection, because some cells come from third-party sites.

const SEPARATOR = ';';
const NEEDS_QUOTES = /[";\r\n]/;
// A cell starting with one of these could run as a formula in Excel or Google Sheets.
const FORMULA_START = /^[=+\-@\t\r]/;

/** One cell, escaped. Null and undefined become empty cells. */
export function csvCell(value) {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  return NEEDS_QUOTES.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * @param {string[]} headers
 * @param {unknown[][]} rows
 * @returns {string} the whole file, with BOM and Windows line endings
 */
export function toCsv(headers, rows) {
  const lines = [headers, ...rows].map((row) => row.map(csvCell).join(SEPARATOR));
  return `﻿${lines.join('\r\n')}\r\n`;
}
