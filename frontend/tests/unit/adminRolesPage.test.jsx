// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminRolesPage, buildRolesCsv } from '../../src/features/system-admin/AdminRolesPage.jsx';

vi.mock('../../src/api/endpoints/admin.js', () => ({
  getRoleMatrix: vi.fn(),
  updateRolePermissions: vi.fn(),
  resetRolePermissions: vi.fn(),
}));

import {
  getRoleMatrix,
  resetRolePermissions,
  updateRolePermissions,
} from '../../src/api/endpoints/admin.js';

const MOCK_MATRIX = {
  enforcementMode: 'legacy',
  families: [
    { key: 'PLATFORM', label: 'Platform', order: 1 },
    { key: 'COLLEGE', label: 'College', order: 2 },
    { key: 'OFFICE_OFFICERS', label: 'Office officers', order: 3 },
    { key: 'RECORDS_AND_LIBRARY', label: 'Records and library', order: 4 },
    { key: 'STUDENTS', label: 'Students', order: 5 },
  ],
  categories: [
    { key: 'CLEARANCE_WORKFLOW', label: 'Clearance workflow', order: 1 },
    { key: 'RECORDS', label: 'Records', order: 2 },
    { key: 'COLLEGE_MANAGEMENT', label: 'College management', order: 3 },
    { key: 'PLATFORM_ADMIN', label: 'Platform administration', order: 4 },
    { key: 'AUDIT_MONITORING', label: 'Audit and monitoring', order: 6 },
    { key: 'STUDENT', label: 'Student', order: 7 },
  ],
  permissions: [
    {
      code: 'APPROVE_RETURN_TASK',
      label: 'Approve or return tasks',
      description: 'Approve or return clearance tasks at the assigned office',
      category: 'CLEARANCE_WORKFLOW',
      categoryLabel: 'Clearance workflow',
      availability: 'AVAILABLE',
      availabilityLabel: null,
      isApprovingPermission: true,
    },
    {
      code: 'VIEW_TASK_QUEUE',
      label: 'View office task queue',
      description: 'View clearance tasks assigned to the officer office',
      category: 'CLEARANCE_WORKFLOW',
      categoryLabel: 'Clearance workflow',
      availability: 'AVAILABLE',
      availabilityLabel: null,
      isApprovingPermission: false,
    },
    {
      code: 'SUBMIT_REQUEST',
      label: 'Create and submit clearance requests',
      description: 'Create, save, submit, cancel, and correct own clearance requests',
      category: 'STUDENT',
      categoryLabel: 'Student',
      availability: 'AVAILABLE',
      availabilityLabel: null,
      isApprovingPermission: false,
    },
    {
      code: 'VIEW_OWN_REQUESTS',
      label: 'View own clearance requests',
      description: 'View own clearance requests, progress status, and completion record',
      category: 'STUDENT',
      categoryLabel: 'Student',
      availability: 'AVAILABLE',
      availabilityLabel: null,
      isApprovingPermission: false,
    },
    {
      code: 'USE_AI_ASSISTANT',
      label: 'Use Clearance Assistant',
      description: 'Ask questions using the Clearance Assistant',
      category: 'STUDENT',
      categoryLabel: 'Student',
      availability: 'AVAILABLE',
      availabilityLabel: null,
      isApprovingPermission: false,
    },
    {
      code: 'MANAGE_KENNEDY_STAFF',
      label: 'Manage Kennedy Library staff and queue',
      description: 'Manage Kennedy Library staff and cross-college library queue',
      category: 'PLATFORM_ADMIN',
      categoryLabel: 'Platform administration',
      availability: 'NOT_YET_AVAILABLE',
      availabilityLabel: 'Not yet available',
      isApprovingPermission: false,
    },
    {
      code: 'MANAGE_ROLES_PERMISSIONS',
      label: 'Manage roles and permissions',
      description: 'View and edit permissions assigned to each role',
      category: 'PLATFORM_ADMIN',
      categoryLabel: 'Platform administration',
      availability: 'AVAILABLE',
      availabilityLabel: null,
      isApprovingPermission: false,
    },
    {
      code: 'READ_AUDIT_GLOBAL',
      label: 'Read global audit log',
      description: 'View and export the university-wide append-only audit log',
      category: 'AUDIT_MONITORING',
      categoryLabel: 'Audit and monitoring',
      availability: 'AVAILABLE',
      availabilityLabel: null,
      isApprovingPermission: false,
    },
  ],
  roles: [
    {
      roleId: 14,
      roleCode: 'ROLE_SYSTEM_ADMIN',
      defaultTitle: 'System Administrator',
      displayTitle: 'System Administrator',
      family: 'PLATFORM',
      familyLabel: 'Platform',
      isApproving: false,
      permissionsVersion: 1,
      activeUserCount: 1,
      openTaskCount: 0,
      activeWorkflowCount: 0,
      isCustomized: false,
      defaultPermissions: ['MANAGE_ROLES_PERMISSIONS', 'READ_AUDIT_GLOBAL'],
      permissions: [
        {
          code: 'MANAGE_ROLES_PERMISSIONS',
          label: 'Manage roles and permissions',
          description: 'View and edit permissions assigned to each role',
          category: 'PLATFORM_ADMIN',
          categoryLabel: 'Platform administration',
          availability: 'AVAILABLE',
        },
        {
          code: 'READ_AUDIT_GLOBAL',
          label: 'Read global audit log',
          description: 'View and export the university-wide append-only audit log',
          category: 'AUDIT_MONITORING',
          categoryLabel: 'Audit and monitoring',
          availability: 'AVAILABLE',
        },
      ],
      constraints: {
        lockedPermissions: [
          {
            code: 'MANAGE_ROLES_PERMISSIONS',
            reason: 'Manage roles and permissions is required on System Administrator so role management and audit access cannot be locked out.',
          },
          {
            code: 'READ_AUDIT_GLOBAL',
            reason: 'Read global audit log is required on System Administrator so role management and audit access cannot be locked out.',
          },
        ],
        allowedPermissionCodes: ['MANAGE_ROLES_PERMISSIONS', 'READ_AUDIT_GLOBAL'],
        isEditable: true,
        readOnlyReason: null,
      },
    },
    {
      roleId: 2,
      roleCode: 'ROLE_DEPARTMENT_OFFICER',
      defaultTitle: 'Department Officer',
      displayTitle: 'Department Officer',
      family: 'OFFICE_OFFICERS',
      familyLabel: 'Office officers',
      isApproving: true,
      permissionsVersion: 1,
      activeUserCount: 1,
      openTaskCount: 2,
      activeWorkflowCount: 3,
      isCustomized: false,
      defaultPermissions: ['APPROVE_RETURN_TASK', 'VIEW_TASK_QUEUE'],
      permissions: [
        {
          code: 'APPROVE_RETURN_TASK',
          label: 'Approve or return tasks',
          description: 'Approve or return clearance tasks at the assigned office',
          category: 'CLEARANCE_WORKFLOW',
          categoryLabel: 'Clearance workflow',
          availability: 'AVAILABLE',
        },
        {
          code: 'VIEW_TASK_QUEUE',
          label: 'View office task queue',
          description: 'View clearance tasks assigned to the officer office',
          category: 'CLEARANCE_WORKFLOW',
          categoryLabel: 'Clearance workflow',
          availability: 'AVAILABLE',
        },
      ],
      constraints: {
        lockedPermissions: [
          {
            code: 'APPROVE_RETURN_TASK',
            reason: 'Approve or return tasks cannot be removed because this role is relied on by 3 active clearance workflows and 2 open tasks.',
          },
          {
            code: 'VIEW_TASK_QUEUE',
            reason: 'View office task queue cannot be removed because this role is relied on by 3 active clearance workflows and 2 open tasks.',
          },
        ],
        allowedPermissionCodes: ['APPROVE_RETURN_TASK', 'VIEW_TASK_QUEUE'],
        isEditable: true,
        readOnlyReason: null,
      },
    },
    {
      roleId: 15,
      roleCode: 'ROLE_KENNEDY_LIBRARY_ADMIN',
      defaultTitle: 'Kennedy Library Administrator',
      displayTitle: 'Kennedy Library Administrator',
      family: 'RECORDS_AND_LIBRARY',
      familyLabel: 'Records and library',
      isApproving: false,
      permissionsVersion: 1,
      activeUserCount: 0,
      openTaskCount: 0,
      activeWorkflowCount: 0,
      isCustomized: false,
      defaultPermissions: ['MANAGE_KENNEDY_STAFF'],
      permissions: [
        {
          code: 'MANAGE_KENNEDY_STAFF',
          label: 'Manage Kennedy Library staff and queue',
          description: 'Manage Kennedy Library staff and cross-college library queue',
          category: 'PLATFORM_ADMIN',
          categoryLabel: 'Platform administration',
          availability: 'NOT_YET_AVAILABLE',
          availabilityLabel: 'Not yet available',
        },
      ],
      constraints: {
        lockedPermissions: [
          {
            code: 'MANAGE_KENNEDY_STAFF',
            reason: 'Not yet available. This permission is read-only until its feature is released.',
          },
        ],
        allowedPermissionCodes: [],
        isEditable: false,
        readOnlyReason: 'This role only contains permissions that are not yet available.',
      },
    },
    {
      roleId: 1,
      roleCode: 'ROLE_STUDENT',
      defaultTitle: 'Student',
      displayTitle: 'Student',
      family: 'STUDENTS',
      familyLabel: 'Students',
      isApproving: false,
      permissionsVersion: 3,
      activeUserCount: 4,
      openTaskCount: 0,
      activeWorkflowCount: 0,
      isCustomized: true,
      defaultPermissions: ['SUBMIT_REQUEST', 'USE_AI_ASSISTANT', 'VIEW_OWN_REQUESTS'],
      permissions: [
        {
          code: 'SUBMIT_REQUEST',
          label: 'Create and submit clearance requests',
          description: 'Create, save, submit, cancel, and correct own clearance requests',
          category: 'STUDENT',
          categoryLabel: 'Student',
          availability: 'AVAILABLE',
        },
        {
          code: 'VIEW_OWN_REQUESTS',
          label: 'View own clearance requests',
          description: 'View own clearance requests, progress status, and completion record',
          category: 'STUDENT',
          categoryLabel: 'Student',
          availability: 'AVAILABLE',
        },
      ],
      constraints: {
        lockedPermissions: [],
        allowedPermissionCodes: ['SUBMIT_REQUEST', 'USE_AI_ASSISTANT', 'VIEW_OWN_REQUESTS'],
        isEditable: true,
        readOnlyReason: null,
      },
    },
  ],
};

function renderPage() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <AdminRolesPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Phase 1b: AdminRolesPage redesign & editor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getRoleMatrix.mockResolvedValue(MOCK_MATRIX);
  });

  it('renders grouped families, readable labels, Not yet available badges, and zero spec/pilot wording', async () => {
    renderPage();

    expect((await screen.findAllByText('System Administrator')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Department Officer').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Kennedy Library Administrator').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Approve or return tasks').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Not yet available/i).length).toBeGreaterThan(0);

    // Zero spec codes or pilot wording
    const bodyText = document.body.textContent || '';
    expect(/\b(SA-10|FR-\d+|BR-\d+|post-pilot|pilot)\b/i.test(bodyText)).toBe(false);
  });

  it('shows the plain-language notice in legacy mode and removes it automatically in database mode', async () => {
    // 1. Legacy mode -> notice is visible
    getRoleMatrix.mockResolvedValueOnce({ ...MOCK_MATRIX, enforcementMode: 'legacy' });
    const first = renderPage();
    expect(
      await screen.findByText(/Changes you save here are recorded but do not change what people can do yet/i)
    ).toBeTruthy();
    first.unmount();

    // 2. Database mode -> notice is automatically absent
    getRoleMatrix.mockResolvedValueOnce({ ...MOCK_MATRIX, enforcementMode: 'database' });
    renderPage();
    await screen.findAllByText('System Administrator');
    expect(
      screen.queryByText(/Changes you save here are recorded but do not change what people can do yet/i)
    ).toBeNull();
  });

  it('supports multi-character typing in search without losing focus and filters by permission label', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findAllByText('System Administrator');
    const searchBox = screen.getByLabelText('Search roles and permissions');
    await user.click(searchBox);
    await user.type(searchBox, 'Department');

    expect(searchBox.value).toBe('Department');
    expect(document.activeElement).toBe(searchBox);
    expect(screen.getAllByText('Department Officer').length).toBeGreaterThan(0);
    expect(screen.queryByText('System Administrator')).toBeNull();
  });

  it('disables strand-guarded permissions in the editor with plain-language reason', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findAllByText('System Administrator');
    const deptRow = screen.getAllByText('Department Officer')[0].closest('tr');
    await user.click(within(deptRow).getByRole('button', { name: /Edit permissions/i }));

    const drawer = await screen.findByRole('dialog');
    const approveCheckbox = within(drawer).getByLabelText(/Approve or return tasks/i);
    const queueCheckbox = within(drawer).getByLabelText(/View office task queue/i);
    expect(approveCheckbox.disabled).toBe(true);
    expect(queueCheckbox.disabled).toBe(true);
    expect(
      within(drawer).getAllByText(/3 active clearance workflows and 2 open tasks/i)
    ).toHaveLength(2);
  });

  it('shows unsaved-changes discard guard, review diff dialog, saves with version, and resets to default', async () => {
    const user = userEvent.setup();
    updateRolePermissions.mockResolvedValue({
      changed: true,
      added: ['USE_AI_ASSISTANT'],
      removed: [],
      role: { ...MOCK_MATRIX.roles[3], permissionsVersion: 4, isCustomized: false },
    });
    resetRolePermissions.mockResolvedValue({
      changed: true,
      added: ['USE_AI_ASSISTANT'],
      removed: [],
      role: { ...MOCK_MATRIX.roles[3], permissionsVersion: 4, isCustomized: false },
    });

    renderPage();
    await screen.findAllByText('System Administrator');

    const studentRow = screen.getAllByText('Student')[0].closest('tr');
    await user.click(within(studentRow).getByRole('button', { name: /Edit permissions/i }));

    const drawer = await screen.findByRole('dialog');
    const aiCheckbox = within(drawer).getByLabelText(/Use Clearance Assistant/i);
    expect(aiCheckbox.checked).toBe(false);
    await user.click(aiCheckbox);
    expect(aiCheckbox.checked).toBe(true);
    expect(within(drawer).getByText(/Unsaved \(\+1 \/ −0\)/i)).toBeTruthy();

    // Clicking Cancel while dirty triggers Discard confirmation dialog
    await user.click(within(drawer).getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Discard unsaved changes?')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Keep editing' }));

    // Clicking Save changes opens review summary showing exact added permission
    await user.click(within(drawer).getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText(/Review permission changes/i)).toBeTruthy();
    expect(screen.getByText(/Added \(1\)/i)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Confirm and save' }));

    await waitFor(() => {
      expect(updateRolePermissions).toHaveBeenCalledWith(1, {
        permissions: ['SUBMIT_REQUEST', 'USE_AI_ASSISTANT', 'VIEW_OWN_REQUESTS'],
        permissionsVersion: 3,
        reason: null,
      });
    });

    // Re-open Student role and test Reset to default flow
    await user.click(within(studentRow).getByRole('button', { name: /Edit permissions/i }));
    const drawer2 = await screen.findByRole('dialog');
    await user.click(within(drawer2).getByRole('button', { name: /Reset to default/i }));
    const resetDialog = await screen.findByText(/Reset to default — Student/i);
    expect(resetDialog).toBeTruthy();
    const confirmButtons = screen.getAllByRole('button', { name: 'Reset to default' });
    await user.click(confirmButtons[confirmButtons.length - 1]);

    await waitFor(() => {
      expect(resetRolePermissions).toHaveBeenCalledWith(1, { permissionsVersion: 3 });
    });
  });

  it('builds formula-safe CSV neutralizing spreadsheet formula prefixes', () => {
    const csv = buildRolesCsv([
      {
        displayTitle: '=HYPERLINK("http://evil")',
        roleCode: 'ROLE_TEST',
        familyLabel: '+Platform',
        isApproving: false,
        permissions: [{ code: 'P1', label: '@Dangerous' }],
      },
    ]);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain("'+Platform");
    expect(csv).toContain("'@Dangerous");
  });
});
