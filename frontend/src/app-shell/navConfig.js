import { OFFICE_ROLE_CODES } from '../auth/RoleGuard.jsx';

export function isNavItemActive(item, pathname) {
  if (!item || !pathname) return false;
  if (Array.isArray(item.children) && item.children.length > 0) {
    if (item.children.some((sub) => pathname === sub.to || pathname.startsWith(`${sub.to}/`))) {
      return true;
    }
  }
  if (item.end) {
    return pathname === item.to;
  }
  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}

export function isGroupCollapsible(group) {
  return Boolean(group?.labelKey && Array.isArray(group.items) && group.items.length > 1);
}

export function findActiveGroupId(groups, pathname) {
  if (!Array.isArray(groups) || !pathname) return null;
  for (const group of groups) {
    if ((group.items || []).some((item) => isNavItemActive(item, pathname))) {
      return group.id;
    }
  }
  return null;
}

/**
 * Shared role navigation definition (groups with items).
 */
export function getNavGroupsForUser(user) {
  if (!user) return [];
  const role = user.primaryRoleCode;
  const officeType = user.office?.officeTypeCode;

  if (role === 'ROLE_STUDENT') {
    return [
      {
        id: 'student-main',
        labelKey: null,
        items: [
          { to: '/student', labelKey: 'nav.dashboard', icon: 'LayoutDashboard', end: true },
          { to: '/announcements', labelKey: 'nav.announcements', icon: 'Megaphone' },
          {
            to: '/student/request',
            labelKey: 'nav.request',
            icon: 'PlusCircle',
            children: [
              { to: '/student/request/UNDERGRADUATE', labelKey: 'nav.requestUndergraduate' },
              { to: '/student/request/EVENING', labelKey: 'nav.requestEvening' },
              { to: '/student/request/GRADUATE', labelKey: 'nav.requestGraduate' },
              { to: '/student/request/LOST_ID', labelKey: 'nav.requestLostId' },
            ],
          },
          { to: '/student/requests', labelKey: 'nav.statusTracking', icon: 'ListChecks' },
          { to: '/my-activity', labelKey: 'nav.myActivity', icon: 'Clock' },
        ],
      },
    ];
  }

  if (OFFICE_ROLE_CODES.includes(role)) {
    const queueLabel = officeType === 'LIBRARY' ? 'nav.libraryQueue' : 'nav.taskQueue';
    const items = [
      { to: '/office', labelKey: 'nav.dashboard', icon: 'LayoutDashboard', end: true },
      { to: '/office/tasks', labelKey: queueLabel, icon: 'Inbox' },
      { to: '/office/decisions', labelKey: 'nav.myDecisions', icon: 'FileCheck2' },
      { to: '/my-activity', labelKey: 'nav.myActivity', icon: 'Clock' },
      { to: '/announcements', labelKey: 'nav.announcements', icon: 'Megaphone' },
    ];
    if (role === 'ROLE_REGISTRAR_OFFICER') {
      items.push({ to: '/office/records', labelKey: 'nav.completedRecords', icon: 'Archive' });
    }
    if (role === 'ROLE_CAMPUS_POLICE_OFFICER') {
      items.push({ to: '/office/access-log', labelKey: 'nav.myAccessLog', icon: 'Shield' });
    }
    return [{ id: 'office-main', labelKey: null, items }];
  }

  if (role === 'ROLE_COLLEGE_ADMIN') {
    return [
      {
        id: 'ca-supervise',
        labelKey: 'nav.groupSupervise',
        items: [
          { to: '/college', labelKey: 'nav.dashboard', icon: 'LayoutDashboard', end: true },
          { to: '/college/requests', labelKey: 'nav.collegeRequests', icon: 'ListChecks' },
        ],
      },
      {
        id: 'ca-offices',
        labelKey: 'nav.groupOfficesPeople',
        items: [
          { to: '/college/academic-structure', labelKey: 'nav.academicStructure', icon: 'GraduationCap' },
          { to: '/college/people', labelKey: 'nav.collegePeople', icon: 'Users' },
          { to: '/college/offices', labelKey: 'nav.offices', icon: 'Building2' },
          { to: '/college/staff', labelKey: 'nav.staffAssignments', icon: 'User' },
          { to: '/college/proposals', labelKey: 'nav.proposals', icon: 'Inbox' },
        ],
      },
      {
        id: 'ca-records',
        labelKey: 'nav.groupRecords',
        items: [{ to: '/college/records', labelKey: 'nav.completedRecords', icon: 'Archive' }],
      },
      {
        id: 'ca-college',
        labelKey: 'nav.groupCollege',
        items: [
          { to: '/college/announcements', labelKey: 'nav.announcements', icon: 'Megaphone' },
          { to: '/college/settings', labelKey: 'nav.collegeSettings', icon: 'Settings' },
          { to: '/my-activity', labelKey: 'nav.myActivity', icon: 'Clock' },
        ],
      },
    ];
  }

  if (role === 'ROLE_SYSTEM_ADMIN') {
    return [
      {
        id: 'sa-platform',
        labelKey: 'nav.groupPlatform',
        items: [{ to: '/admin', labelKey: 'nav.dashboard', icon: 'LayoutDashboard', end: true }],
      },
      {
        id: 'sa-org',
        labelKey: 'nav.groupOrganisation',
        items: [
          { to: '/admin/colleges', labelKey: 'nav.colleges', icon: 'Building2' },
          { to: '/offices', labelKey: 'nav.offices', icon: 'Building2' },
          { to: '/admin/academic-structure', labelKey: 'nav.academicStructure', icon: 'GraduationCap' },
          { to: '/admin/users', labelKey: 'nav.usersRoles', icon: 'Users' },
          { to: '/admin/roles', labelKey: 'nav.rolesPermissions', icon: 'Shield' },
          { to: '/admin/titles', labelKey: 'nav.displayTitles', icon: 'FileText' },
        ],
      },
      {
        id: 'sa-workflows',
        labelKey: 'nav.groupWorkflows',
        items: [
          { to: '/admin/workflows', labelKey: 'nav.formWorkflows', icon: 'GitBranch' },
          { to: '/admin/cross-college', labelKey: 'nav.crossCollegeOffices', icon: 'Globe' },
        ],
      },
      {
        id: 'sa-config',
        labelKey: 'nav.groupConfiguration',
        items: [
          { to: '/admin/settings', labelKey: 'nav.platformSettings', icon: 'Settings' },
          { to: '/admin/import', labelKey: 'nav.dataImport', icon: 'Upload' },
          { to: '/admin/ai-knowledge', labelKey: 'nav.aiKnowledge', icon: 'Sparkles' },
        ],
      },
      {
        id: 'sa-oversight',
        labelKey: 'nav.groupOversight',
        items: [
          {
            to: '/admin/proposals',
            labelKey: 'nav.proposals',
            icon: 'Inbox',
            badgeKey: 'adminProposalsPending',
          },
          { to: '/admin/audit', labelKey: 'nav.auditLog', icon: 'BookOpen' },
          { to: '/my-activity', labelKey: 'nav.myActivity', icon: 'Clock' },
          { to: '/admin/announcements', labelKey: 'nav.announcements', icon: 'Megaphone' },
        ],
      },
    ];
  }

  return [];
}
