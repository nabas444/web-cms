/**
 * RFC-4180 CSV serializer with OWASP spreadsheet formula-injection neutralization.
 * Neutralizes cells starting with =, +, -, @, TAB, CR (or leading whitespace followed by =, +, -, @)
 * by prefixing a single apostrophe so Excel / LibreOffice / Google Sheets treat the value as text.
 */
const FORMULA_INJECTION_RE = /^[=+\-@\t\r]|^\s+[=+\-@]/;

export function csvCell(value) {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (FORMULA_INJECTION_RE.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsv(headers, rows, { bom = true } = {}) {
  const head = headers.map(csvCell).join(',');
  const body = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  const content = body ? `${head}\r\n${body}` : head;
  return bom ? `\uFEFF${content}` : content;
}
