import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getNavGroupsForUser } from '../../src/app-shell/navConfig.js';

function walkJsFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkJsFiles(full, out);
    else if (/\.(js|jsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe('Fix 9: No specification codes or governance boundary banners in UI & Audit Log nav restriction', () => {
  it('contains zero visible FR/BR/NFR/DC codes or Governance Boundary strings in frontend/src', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const pattern = /(\b(?:FR|BR|NFR)-\d{2,3}\b|\bDC-\d{2}\b|governance boundary|aggregate-only|never visible)/i;
    const violations = [];

    for (const file of walkJsFiles(srcRoot)) {
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (!pattern.test(trimmed)) return;
        if (
          trimmed.startsWith('//') ||
          trimmed.startsWith('*') ||
          trimmed.startsWith('/*') ||
          trimmed.startsWith('{/*')
        ) {
          return;
        }
        violations.push(`${path.relative(srcRoot, file)}:${idx + 1}: ${trimmed}`);
      });
    }

    expect(violations).toEqual([]);
  });

  it('shows Audit Log nav item ONLY to System Admin, while keeping My Activity for all roles', () => {
    const roles = [
      'ROLE_STUDENT',
      'ROLE_DEPARTMENT_OFFICER',
      'ROLE_CAMPUS_POLICE_OFFICER',
      'ROLE_REGISTRAR_OFFICER',
      'ROLE_COLLEGE_ADMIN',
      'ROLE_SYSTEM_ADMIN',
    ];

    for (const role of roles) {
      const groups = getNavGroupsForUser({ primaryRoleCode: role, office: {} });
      const links = groups.flatMap((g) => g.items.map((i) => i.to));
      expect(links).toContain('/my-activity');
      if (role === 'ROLE_SYSTEM_ADMIN') {
        expect(links).toContain('/admin/audit');
      } else {
        expect(links).not.toContain('/admin/audit');
        expect(links).not.toContain('/college/audit');
      }
    }
  });
});
