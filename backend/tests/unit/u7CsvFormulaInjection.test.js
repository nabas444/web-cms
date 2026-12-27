import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { csvCell, buildCsv } from '../../src/utils/csv.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendSrcDir = path.resolve(__dirname, '..', '..', 'src');

function walkJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkJsFiles(full));
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

describe('U7 — Backend CSV formula-injection protection', () => {
  it('neutralizes all spreadsheet formula triggers (=, +, -, @, TAB, CR, leading-space =)', () => {
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell("+cmd|' /C calc'!A0")).toBe("'+cmd|' /C calc'!A0");
    expect(csvCell('-2+3')).toBe("'-2+3");
    expect(csvCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(csvCell('\t=HYPERLINK("http://evil")')).toBe('"\'\t=HYPERLINK(""http://evil"")"');
    expect(csvCell('\r=1+1')).toBe('"\'\r=1+1"');
    expect(csvCell('  =1+1')).toBe("'  =1+1");
  });

  it('preserves safe normal values and quotes commas/quotes/newlines cleanly', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell('CNCS')).toBe('CNCS');
    expect(csvCell('College, Main "4 Kilo"')).toBe('"College, Main ""4 Kilo"""');
  });

  it('buildCsv produces BOM-prefixed RFC-4180 CSV with neutralized cells', () => {
    const csv = buildCsv(['Name', 'Reason'], [['=EVIL()', 'Normal, text']]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toBe('\uFEFFName,Reason\r\n\'=EVIL(),"Normal, text"');
  });

  it('has no duplicate custom csvCell/escapeCsvCell implementations left in backend/src', () => {
    const files = walkJsFiles(backendSrcDir);
    const duplicates = [];
    for (const file of files) {
      if (file.endsWith(path.join('utils', 'csv.js'))) continue;
      const content = fs.readFileSync(file, 'utf8');
      if (/function\s+(csvCell|escapeCsvCell)\s*\(/.test(content)) {
        duplicates.push(path.relative(backendSrcDir, file));
      }
    }
    expect(duplicates).toEqual([]);
  });
});
