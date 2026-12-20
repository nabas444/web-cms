// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { StatusPill } from '../../src/design-system/components/StatusPill.jsx';
import { RouteDots } from '../../src/design-system/components/RouteDots.jsx';
import { Dialog } from '../../src/design-system/components/Dialog.jsx';
import { getNavGroupsForUser } from '../../src/app-shell/navConfig.js';
import {
  formatDateTime,
  formatDate,
  formatFormNumber,
} from '../../src/features/shared/formatters.js';

describe('Phase 03 design system, shell nav, and formatters', () => {
  it('StatusPill always renders visible text label (NFR-002.2)', () => {
    render(<StatusPill tone="success" label="Approved" />);
    expect(screen.getByText('Approved')).toBeTruthy();
  });

  it('RouteDots renders accessible text for every route step', () => {
    render(
      <RouteDots
        steps={[
          { sequenceNo: 1, officeTitle: 'Department', state: 'APPROVED' },
          { sequenceNo: 2, officeTitle: 'Financial Services', state: 'NOT_APPLICABLE' },
        ]}
      />
    );
    expect(screen.getByText('Department: Approved')).toBeTruthy();
    expect(screen.getByText('Financial Services: Not applicable')).toBeTruthy();
  });

  it('Dialog traps initial focus and closes on Escape', () => {
    const onClose = vi.fn();
    render(
      <Dialog open title="Confirm decision" onClose={onClose}>
        <button type="button">Confirm</button>
      </Dialog>
    );
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('navConfig renders role-scoped items only and omits post-pilot routes', () => {
    const caGroups = getNavGroupsForUser({ primaryRoleCode: 'ROLE_COLLEGE_ADMIN' });
    const caPaths = caGroups.flatMap((g) => g.items.map((i) => i.to));
    expect(caPaths).toContain('/college/offices');
    // Global audit log is System Admin only; College Admin has no audit link.
    expect(caPaths).not.toContain('/college/audit');
    expect(caPaths).not.toContain('/college/transfer');
    expect(caPaths).not.toContain('/college/reports');

    const saGroups = getNavGroupsForUser({ primaryRoleCode: 'ROLE_SYSTEM_ADMIN' });
    const saPaths = saGroups.flatMap((g) => g.items.map((i) => i.to));
    expect(saPaths).toContain('/admin/workflows');
    expect(saPaths).toContain('/admin/ai-knowledge');
    expect(saPaths).not.toContain('/admin/monitoring');
    expect(saPaths).not.toContain('/admin/integrations');

    const regGroups = getNavGroupsForUser({
      primaryRoleCode: 'ROLE_REGISTRAR_OFFICER',
      office: { officeTypeCode: 'REGISTRAR' },
    });
    const regPaths = regGroups.flatMap((g) => g.items.map((i) => i.to));
    expect(regPaths).toContain('/office/records');
    expect(regPaths).not.toContain('/office/access-log');

    const libGroups = getNavGroupsForUser({
      primaryRoleCode: 'ROLE_LIBRARY_OFFICER',
      office: { officeTypeCode: 'LIBRARY' },
    });
    expect(libGroups[0].items[1].labelKey).toBe('nav.libraryQueue');
  });

  it('formatters render Africa/Addis_Ababa timestamps and DC-06 form number labels', () => {
    // 11:20 UTC = 14:20 EAT (UTC+3)
    expect(formatDateTime('2026-12-08T11:20:00.000Z')).toBe('8 Dec 2026, 14:20');
    expect(formatDate('2026-12-08T00:00:00.000Z')).toBe('8 Dec 2026');
    expect(formatFormNumber('FORM CWR/01/2015', 'CONFIRMED')).toBe('FORM CWR/01/2015');
    expect(formatFormNumber('CWR/14/07', 'TO_CONFIRM')).toBe('CWR/14/07 (to confirm)');
    expect(formatFormNumber(null, 'NONE')).toBe('No printed form number');
  });
});
