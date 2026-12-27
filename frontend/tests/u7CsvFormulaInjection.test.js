import { describe, it, expect } from 'vitest';
import { buildCsv } from '../src/design-system/utils/csvExport.js';

describe('U7 — Frontend buildCsv neutralizes CSV formula injection', () => {
  it('prefixes dangerous leading formula characters (=, +, -, @, tab, CR, leading-space =) with an apostrophe', () => {
    const csv = buildCsv(
      [
        { key: 'name', label: 'Name' },
        { key: 'note', label: 'Note' },
      ],
      [
        { name: '=1+1', note: '+cmd|\' /C calc\'!A0' },
        { name: '-2+3', note: '@SUM(A1:A2)' },
        { name: '\t=HYPERLINK("http://evil")', note: '  =IMPORTXML("http://evil","/")' },
      ]
    );

    const lines = csv.split('\r\n');
    expect(lines[1]).toContain("'=1+1");
    expect(lines[1]).toContain("'+cmd|");
    expect(lines[2]).toContain("'-2+3");
    expect(lines[2]).toContain("'@SUM(A1:A2)");
    expect(lines[3]).toContain("'\t=HYPERLINK");
    expect(lines[3]).toContain("'  =IMPORTXML");
  });
});
