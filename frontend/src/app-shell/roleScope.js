const OFFICER_SHORT_TITLES = {
  REGISTRAR: 'Registrar',
  LIBRARY: 'Library',
  FINANCIAL_SERVICES: 'Finance',
  DEPARTMENT: 'Department',
  DEAN_OF_STUDENTS: 'Dean of Students',
  STUDENT_SERVICES: 'Student Svc',
  STUDENT_BUSINESS_AFFAIRS: 'Business Affairs',
  CAMPUS_POLICE: 'Campus Police',
  FACULTY_ADVISOR: 'Faculty Advisor',
  ASSOCIATE_DEAN: 'Associate Dean',
  BOOKSTORE: 'Bookstore',
  PROPERTY: 'Property',
};

/**
 * Derives a short, never-truncated role + scope label for the top header pill,
 * plus full scope details for tooltips, the user menu, and the Profile hero.
 */
export function getUserRoleScope(user) {
  if (!user) {
    return {
      shortLabel: '',
      fullScope: '',
      roleLabel: '',
      scopeName: '',
      roleTone: 'neutral',
      iconName: 'User',
    };
  }

  const code = user.primaryRoleCode || '';
  const collegeCode = user.college?.code || '';
  const collegeName = user.college?.name || '';
  const officeTitle = user.office?.title || '';
  const officeTypeCode = user.office?.officeTypeCode || '';
  const isCrossCollege = user.office?.scopeType === 'CROSS_COLLEGE';
  const primaryAssignment =
    user.assignments?.find((a) => Number(a.assignmentId) === Number(user.actingAssignmentId)) ||
    user.assignments?.[0];
  const resolvedRoleTitle = primaryAssignment?.roleTitle || '';

  if (code === 'ROLE_SYSTEM_ADMIN') {
    return {
      shortLabel: 'System Admin',
      fullScope: user.headerChip || 'Addis Ababa University · System Administrator',
      roleLabel: resolvedRoleTitle || 'System Administrator',
      scopeName: 'Addis Ababa University',
      roleTone: 'info',
      iconName: 'ShieldCheck',
    };
  }

  if (code === 'ROLE_COLLEGE_ADMIN') {
    return {
      shortLabel: collegeCode ? `College Admin · ${collegeCode}` : 'College Admin',
      fullScope:
        user.headerChip ||
        (collegeName ? `${collegeName} · College Administrator` : 'College Administrator'),
      roleLabel: resolvedRoleTitle || 'College Administrator',
      scopeName: collegeName || 'College',
      roleTone: 'info',
      iconName: 'Building2',
    };
  }

  if (code === 'ROLE_STUDENT') {
    return {
      shortLabel: collegeCode ? `Student · ${collegeCode}` : 'Student',
      fullScope: user.headerChip || (collegeName ? `${collegeName} · Student` : 'Student'),
      roleLabel: resolvedRoleTitle || 'Student',
      scopeName: collegeName || 'Addis Ababa University',
      roleTone: 'info',
      iconName: 'GraduationCap',
    };
  }

  // Approving Officer roles
  const isKennedy = officeTitle.toLowerCase().includes('kennedy');
  const shortOffice = isKennedy
    ? 'Kennedy Library'
    : OFFICER_SHORT_TITLES[officeTypeCode] ||
      (officeTitle ? officeTitle.split('·')[0].trim() : resolvedRoleTitle || 'Officer');

  const shortLabel =
    !isCrossCollege && collegeCode ? `${shortOffice} · ${collegeCode}` : shortOffice;
  const scopeName = [collegeName, officeTitle].filter(Boolean).join(' · ') || 'Clearing Office';

  return {
    shortLabel,
    fullScope: user.headerChip || scopeName,
    roleLabel: resolvedRoleTitle || officeTitle || 'Approving Officer',
    scopeName,
    roleTone: 'info',
    iconName: 'Shield',
  };
}
