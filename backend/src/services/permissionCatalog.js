import { OFFICE_ROLES, ROLE_CODE } from '../config/constants.js';

export const PERMISSION_AVAILABILITY = Object.freeze({
  AVAILABLE: 'AVAILABLE',
  NOT_YET_AVAILABLE: 'NOT_YET_AVAILABLE',
  RETIRED: 'RETIRED',
});

export const PERMISSION_CATEGORY = Object.freeze({
  CLEARANCE_WORKFLOW: { key: 'CLEARANCE_WORKFLOW', label: 'Clearance workflow', order: 1 },
  RECORDS: { key: 'RECORDS', label: 'Records', order: 2 },
  COLLEGE_MANAGEMENT: { key: 'COLLEGE_MANAGEMENT', label: 'College management', order: 3 },
  PLATFORM_ADMIN: { key: 'PLATFORM_ADMIN', label: 'Platform administration', order: 4 },
  ANNOUNCEMENTS: { key: 'ANNOUNCEMENTS', label: 'Announcements', order: 5 },
  AUDIT_MONITORING: { key: 'AUDIT_MONITORING', label: 'Audit and monitoring', order: 6 },
  STUDENT: { key: 'STUDENT', label: 'Student', order: 7 },
});

export const ROLE_FAMILY = Object.freeze({
  PLATFORM: { key: 'PLATFORM', label: 'Platform', order: 1 },
  COLLEGE: { key: 'COLLEGE', label: 'College', order: 2 },
  OFFICE_OFFICERS: { key: 'OFFICE_OFFICERS', label: 'Office officers', order: 3 },
  RECORDS_AND_LIBRARY: { key: 'RECORDS_AND_LIBRARY', label: 'Records and library', order: 4 },
  STUDENTS: { key: 'STUDENTS', label: 'Students', order: 5 },
});

export const APPROVING_PERMISSION_CODES = Object.freeze([
  'APPROVE_RETURN_TASK',
  'VERIFY_PAYMENT_1',
  'VERIFY_PAYMENT_2',
]);

export const WORKFLOW_STRAND_GUARD_PERMISSIONS = Object.freeze([
  'APPROVE_RETURN_TASK',
  'VIEW_TASK_QUEUE',
]);

export const SYSTEM_ADMIN_LOCKED_PERMISSIONS = Object.freeze([
  'MANAGE_ROLES_PERMISSIONS',
  'READ_AUDIT_GLOBAL',
  'MONITOR_AGGREGATES',
  'MANAGE_ROLE_ASSIGNMENTS',
]);

export const COLLEGE_ADMIN_LOCKED_PERMISSIONS = Object.freeze([
  'MONITOR_COLLEGE_REQUESTS',
]);

export const STUDENT_LOCKED_PERMISSIONS = Object.freeze([
  'SUBMIT_REQUEST',
  'VIEW_OWN_REQUESTS',
]);

export const NOT_YET_AVAILABLE_PERMISSIONS = Object.freeze([
  'TRANSFER_RECORDS',
  'ACKNOWLEDGE_TRANSFER',
  'SEARCH_ARCHIVE',
  'MANAGE_KENNEDY_STAFF',
]);

export const RETIRED_PERMISSIONS = Object.freeze(['READ_AUDIT_COLLEGE']);

export const ADDITIVE_PERMISSIONS = Object.freeze([
  {
    code: 'MANAGE_ROLES_PERMISSIONS',
    description: 'View and edit permissions assigned to each role',
  },
  {
    code: 'MANAGE_ACADEMIC_STRUCTURE',
    description: 'Manage colleges, schools, departments, and programs',
  },
  {
    code: 'MANAGE_PROPOSALS',
    description: 'Review and decide college proposals and student reports',
  },
  {
    code: 'MANAGE_KNOWLEDGE_BASE',
    description: 'Upload, approve, and manage clearance assistant knowledge documents',
  },
  {
    code: 'SUBMIT_PROPOSALS',
    description: 'Submit proposals and student reports to the System Administrator',
  },
  {
    code: 'USE_AI_ASSISTANT',
    description: 'Ask questions using the Clearance Assistant',
  },
]);

export const ADDITIVE_DEFAULT_ROLE_LINKS = Object.freeze([
  { roleCode: ROLE_CODE.SYSTEM_ADMIN, permissionCode: 'MANAGE_ROLES_PERMISSIONS' },
  { roleCode: ROLE_CODE.SYSTEM_ADMIN, permissionCode: 'MANAGE_ACADEMIC_STRUCTURE' },
  { roleCode: ROLE_CODE.SYSTEM_ADMIN, permissionCode: 'MANAGE_PROPOSALS' },
  { roleCode: ROLE_CODE.SYSTEM_ADMIN, permissionCode: 'MANAGE_KNOWLEDGE_BASE' },
  { roleCode: ROLE_CODE.COLLEGE_ADMIN, permissionCode: 'SUBMIT_PROPOSALS' },
  { roleCode: ROLE_CODE.STUDENT, permissionCode: 'USE_AI_ASSISTANT' },
]);

/**
 * Canonical catalog of all 38 permission codes with plain-language labels,
 * categories, availability status, and allowed role families.
 */
export const PERMISSION_CATALOG = Object.freeze({
  // Student
  SUBMIT_REQUEST: Object.freeze({
    code: 'SUBMIT_REQUEST',
    label: 'Create and submit clearance requests',
    description: 'Create, save, submit, cancel, and correct own clearance requests',
    category: 'STUDENT',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['STUDENTS'],
    isApprovingPermission: false,
  }),
  VIEW_OWN_REQUESTS: Object.freeze({
    code: 'VIEW_OWN_REQUESTS',
    label: 'View own clearance requests',
    description: 'View own clearance requests, progress status, and completion record',
    category: 'STUDENT',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['STUDENTS'],
    isApprovingPermission: false,
  }),
  USE_AI_ASSISTANT: Object.freeze({
    code: 'USE_AI_ASSISTANT',
    label: 'Use Clearance Assistant',
    description: 'Ask questions using the Clearance Assistant',
    category: 'STUDENT',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['STUDENTS'],
    isApprovingPermission: false,
  }),
  USE_CHATBOT: Object.freeze({
    code: 'USE_CHATBOT',
    label: 'Use student guidance chat',
    description: 'Start conversations and ask clearance procedure questions in the assistant panel',
    category: 'STUDENT',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['STUDENTS'],
    isApprovingPermission: false,
  }),

  // Clearance workflow
  VIEW_TASK_QUEUE: Object.freeze({
    code: 'VIEW_TASK_QUEUE',
    label: 'View office task queue',
    description: 'View clearance tasks assigned to the officer office',
    category: 'CLEARANCE_WORKFLOW',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['OFFICE_OFFICERS'],
    isApprovingPermission: false,
  }),
  APPROVE_RETURN_TASK: Object.freeze({
    code: 'APPROVE_RETURN_TASK',
    label: 'Approve or return tasks',
    description: 'Approve or return clearance tasks at the assigned office',
    category: 'CLEARANCE_WORKFLOW',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['OFFICE_OFFICERS'],
    isApprovingPermission: true,
  }),
  VERIFY_PAYMENT_1: Object.freeze({
    code: 'VERIFY_PAYMENT_1',
    label: 'Verify police receipt payment',
    description: 'Verify the Woreda or Sub-city police receipt for lost ID requests',
    category: 'CLEARANCE_WORKFLOW',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['OFFICE_OFFICERS'],
    allowedRoles: [ROLE_CODE.CAMPUS_POLICE_OFFICER],
    isApprovingPermission: true,
  }),
  VERIFY_PAYMENT_2: Object.freeze({
    code: 'VERIFY_PAYMENT_2',
    label: 'Verify ID replacement payment',
    description: 'Verify the ID replacement fee evidence for lost ID requests',
    category: 'CLEARANCE_WORKFLOW',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['OFFICE_OFFICERS'],
    allowedRoles: [ROLE_CODE.REGISTRAR_OFFICER],
    isApprovingPermission: true,
  }),
  VIEW_STUDENT_PHOTO: Object.freeze({
    code: 'VIEW_STUDENT_PHOTO',
    label: 'View student identity photo',
    description: 'Open a student identity photo during lost ID verification (every view is logged)',
    category: 'CLEARANCE_WORKFLOW',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['OFFICE_OFFICERS'],
    allowedRoles: [ROLE_CODE.CAMPUS_POLICE_OFFICER],
    isApprovingPermission: false,
  }),

  // Records
  VIEW_COMPLETED_RECORDS: Object.freeze({
    code: 'VIEW_COMPLETED_RECORDS',
    label: 'View completed clearance records',
    description: 'Search and open completed clearance records within scope',
    category: 'RECORDS',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['COLLEGE', 'OFFICE_OFFICERS'],
    allowedRoles: [ROLE_CODE.COLLEGE_ADMIN, ROLE_CODE.REGISTRAR_OFFICER],
    isApprovingPermission: false,
  }),
  MARK_RECORD_FILED: Object.freeze({
    code: 'MARK_RECORD_FILED',
    label: 'Mark completed records as filed',
    description: 'Mark completed clearance records as filed without changing clearance status',
    category: 'RECORDS',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['COLLEGE'],
    isApprovingPermission: false,
  }),
  TRANSFER_RECORDS: Object.freeze({
    code: 'TRANSFER_RECORDS',
    label: 'Transfer records to central records',
    description: 'Transfer eligible undergraduate records to central records',
    category: 'RECORDS',
    availability: PERMISSION_AVAILABILITY.NOT_YET_AVAILABLE,
    availabilityLabel: 'Not yet available',
    allowedFamilies: ['COLLEGE'],
    isApprovingPermission: false,
  }),
  ACKNOWLEDGE_TRANSFER: Object.freeze({
    code: 'ACKNOWLEDGE_TRANSFER',
    label: 'Acknowledge incoming record transfers',
    description: 'Acknowledge or return an incoming record transfer',
    category: 'RECORDS',
    availability: PERMISSION_AVAILABILITY.NOT_YET_AVAILABLE,
    availabilityLabel: 'Not yet available',
    allowedFamilies: ['RECORDS_AND_LIBRARY'],
    isApprovingPermission: false,
  }),
  SEARCH_ARCHIVE: Object.freeze({
    code: 'SEARCH_ARCHIVE',
    label: 'Search central clearance archive',
    description: 'Search and open records stored in the central clearance archive',
    category: 'RECORDS',
    availability: PERMISSION_AVAILABILITY.NOT_YET_AVAILABLE,
    availabilityLabel: 'Not yet available',
    allowedFamilies: ['RECORDS_AND_LIBRARY'],
    isApprovingPermission: false,
  }),

  // College management
  MONITOR_COLLEGE_REQUESTS: Object.freeze({
    code: 'MONITOR_COLLEGE_REQUESTS',
    label: 'Monitor college clearance requests',
    description: 'Monitor clearance requests and progress within the assigned college',
    category: 'COLLEGE_MANAGEMENT',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['COLLEGE'],
    isApprovingPermission: false,
  }),
  REASSIGN_TASK: Object.freeze({
    code: 'REASSIGN_TASK',
    label: 'Reassign office tasks',
    description: 'Reassign a pending task to another officer in the same clearing office',
    category: 'COLLEGE_MANAGEMENT',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['COLLEGE'],
    isApprovingPermission: false,
  }),
  SEND_REMINDER: Object.freeze({
    code: 'SEND_REMINDER',
    label: 'Send office reminders',
    description: 'Send reminders to clearing offices for pending or overdue tasks',
    category: 'COLLEGE_MANAGEMENT',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['COLLEGE'],
    isApprovingPermission: false,
  }),
  MANAGE_OFFICES_OFFICERS: Object.freeze({
    code: 'MANAGE_OFFICES_OFFICERS',
    label: 'Manage college offices and assignments',
    description: 'Create, edit, and deactivate clearing offices and assign existing officers in the assigned college',
    category: 'COLLEGE_MANAGEMENT',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['COLLEGE'],
    isApprovingPermission: false,
  }),
  MANAGE_COLLEGE_SETTINGS: Object.freeze({
    code: 'MANAGE_COLLEGE_SETTINGS',
    label: 'Manage college settings and labels',
    description: 'Edit permitted display labels and the lost ID fee for the assigned college',
    category: 'COLLEGE_MANAGEMENT',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['COLLEGE'],
    isApprovingPermission: false,
  }),
  SUBMIT_PROPOSALS: Object.freeze({
    code: 'SUBMIT_PROPOSALS',
    label: 'Submit proposals and student reports',
    description: 'Submit proposals and student reports to the System Administrator',
    category: 'COLLEGE_MANAGEMENT',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['COLLEGE'],
    isApprovingPermission: false,
  }),

  // Announcements
  PUBLISH_ANNOUNCEMENT_COLLEGE: Object.freeze({
    code: 'PUBLISH_ANNOUNCEMENT_COLLEGE',
    label: 'Publish college announcements',
    description: 'Create, edit, publish, and archive announcements for the assigned college',
    category: 'ANNOUNCEMENTS',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['COLLEGE'],
    isApprovingPermission: false,
  }),
  PUBLISH_ANNOUNCEMENT_UNIVERSITY: Object.freeze({
    code: 'PUBLISH_ANNOUNCEMENT_UNIVERSITY',
    label: 'Publish university-wide announcements',
    description: 'Create, edit, publish, and archive university-wide announcements',
    category: 'ANNOUNCEMENTS',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['PLATFORM'],
    isApprovingPermission: false,
  }),

  // Audit and monitoring
  MONITOR_AGGREGATES: Object.freeze({
    code: 'MONITOR_AGGREGATES',
    label: 'View university-wide summary statistics',
    description: 'View aggregate clearance counts and platform dashboard metrics',
    category: 'AUDIT_MONITORING',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['PLATFORM'],
    isApprovingPermission: false,
  }),
  READ_AUDIT_GLOBAL: Object.freeze({
    code: 'READ_AUDIT_GLOBAL',
    label: 'Read global audit log',
    description: 'View and export the university-wide append-only audit log',
    category: 'AUDIT_MONITORING',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['PLATFORM'],
    lockedOnRoles: [ROLE_CODE.SYSTEM_ADMIN],
    isApprovingPermission: false,
  }),
  VIEW_CHATBOT_USAGE: Object.freeze({
    code: 'VIEW_CHATBOT_USAGE',
    label: 'View assistant usage summary',
    description: 'View aggregate assistant usage counts, limits, and knowledge indexing status',
    category: 'AUDIT_MONITORING',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['PLATFORM'],
    isApprovingPermission: false,
  }),
  READ_AUDIT_COLLEGE: Object.freeze({
    code: 'READ_AUDIT_COLLEGE',
    label: 'Read college audit log',
    description: 'Retired permission; audit log access is restricted to the System Administrator',
    category: 'AUDIT_MONITORING',
    availability: PERMISSION_AVAILABILITY.RETIRED,
    availabilityLabel: 'Unavailable',
    allowedFamilies: [],
    isApprovingPermission: false,
  }),

  // Platform administration
  MANAGE_COLLEGES: Object.freeze({
    code: 'MANAGE_COLLEGES',
    label: 'Manage colleges and clearing offices',
    description: 'Register and manage colleges and clearing offices across the university',
    category: 'PLATFORM_ADMIN',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['PLATFORM'],
    isApprovingPermission: false,
  }),
  MANAGE_ACADEMIC_STRUCTURE: Object.freeze({
    code: 'MANAGE_ACADEMIC_STRUCTURE',
    label: 'Manage academic structure',
    description: 'Manage colleges, schools, departments, and academic programs',
    category: 'PLATFORM_ADMIN',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['PLATFORM'],
    isApprovingPermission: false,
  }),
  MANAGE_ROLE_ASSIGNMENTS: Object.freeze({
    code: 'MANAGE_ROLE_ASSIGNMENTS',
    label: 'Manage users and role assignments',
    description: 'Create accounts, change roles, manage scopes and status, and restore accounts',
    category: 'PLATFORM_ADMIN',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['PLATFORM'],
    isApprovingPermission: false,
  }),
  MANAGE_ROLES_PERMISSIONS: Object.freeze({
    code: 'MANAGE_ROLES_PERMISSIONS',
    label: 'Manage roles and permissions',
    description: 'View and edit permissions assigned to each role',
    category: 'PLATFORM_ADMIN',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['PLATFORM'],
    lockedOnRoles: [ROLE_CODE.SYSTEM_ADMIN],
    isApprovingPermission: false,
  }),
  MANAGE_DISPLAY_TITLES: Object.freeze({
    code: 'MANAGE_DISPLAY_TITLES',
    label: 'Manage global display titles',
    description: 'Edit global display title templates for roles and offices',
    category: 'PLATFORM_ADMIN',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['PLATFORM'],
    isApprovingPermission: false,
  }),
  MANAGE_WORKFLOWS: Object.freeze({
    code: 'MANAGE_WORKFLOWS',
    label: 'Manage clearance workflows',
    description: 'Edit and publish clearance workflow versions and routing rules',
    category: 'PLATFORM_ADMIN',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['PLATFORM'],
    isApprovingPermission: false,
  }),
  MANAGE_PLATFORM_SETTINGS: Object.freeze({
    code: 'MANAGE_PLATFORM_SETTINGS',
    label: 'Manage platform settings',
    description: 'Edit platform settings, deadlines, reminders, and email delivery checks',
    category: 'PLATFORM_ADMIN',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['PLATFORM'],
    isApprovingPermission: false,
  }),
  IMPORT_DATA: Object.freeze({
    code: 'IMPORT_DATA',
    label: 'Import university data and users',
    description: 'Run bulk imports for academic records, students, and staff accounts',
    category: 'PLATFORM_ADMIN',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['PLATFORM'],
    isApprovingPermission: false,
  }),
  MANAGE_PROPOSALS: Object.freeze({
    code: 'MANAGE_PROPOSALS',
    label: 'Review college proposals and reports',
    description: 'Review and decide college proposals and student reports',
    category: 'PLATFORM_ADMIN',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['PLATFORM'],
    isApprovingPermission: false,
  }),
  MANAGE_KNOWLEDGE_BASE: Object.freeze({
    code: 'MANAGE_KNOWLEDGE_BASE',
    label: 'Manage assistant knowledge base',
    description: 'Upload, approve, and manage clearance assistant knowledge documents',
    category: 'PLATFORM_ADMIN',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['PLATFORM'],
    isApprovingPermission: false,
  }),
  MANAGE_KNOWLEDGE_DOCUMENTS: Object.freeze({
    code: 'MANAGE_KNOWLEDGE_DOCUMENTS',
    label: 'Manage official knowledge documents',
    description: 'Upload, approve, version, archive, and re-index official clearance guidance documents',
    category: 'PLATFORM_ADMIN',
    availability: PERMISSION_AVAILABILITY.AVAILABLE,
    allowedFamilies: ['PLATFORM'],
    isApprovingPermission: false,
  }),
  MANAGE_KENNEDY_STAFF: Object.freeze({
    code: 'MANAGE_KENNEDY_STAFF',
    label: 'Manage Kennedy Library staff and queue',
    description: 'Manage Kennedy Library staff and cross-college library queue',
    category: 'PLATFORM_ADMIN',
    availability: PERMISSION_AVAILABILITY.NOT_YET_AVAILABLE,
    availabilityLabel: 'Not yet available',
    allowedFamilies: ['RECORDS_AND_LIBRARY'],
    isApprovingPermission: false,
  }),
});

export function getRoleFamily(roleCode) {
  if (roleCode === ROLE_CODE.SYSTEM_ADMIN) return 'PLATFORM';
  if (roleCode === ROLE_CODE.COLLEGE_ADMIN) return 'COLLEGE';
  if (OFFICE_ROLES.includes(roleCode)) return 'OFFICE_OFFICERS';
  if (
    roleCode === ROLE_CODE.KENNEDY_LIBRARY_ADMIN ||
    roleCode === ROLE_CODE.CENTRAL_RECORDS
  ) {
    return 'RECORDS_AND_LIBRARY';
  }
  if (roleCode === ROLE_CODE.STUDENT) return 'STUDENTS';
  return 'OFFICE_OFFICERS';
}

const DEFAULT_ROLE_PERMISSION_MAP = Object.freeze({
  [ROLE_CODE.STUDENT]: ['SUBMIT_REQUEST', 'USE_AI_ASSISTANT', 'USE_CHATBOT', 'VIEW_OWN_REQUESTS'],
  [ROLE_CODE.DEPARTMENT_OFFICER]: ['APPROVE_RETURN_TASK', 'VIEW_TASK_QUEUE'],
  [ROLE_CODE.FACULTY_ADVISOR]: ['APPROVE_RETURN_TASK', 'VIEW_TASK_QUEUE'],
  [ROLE_CODE.ASSOCIATE_DEAN]: ['APPROVE_RETURN_TASK', 'VIEW_TASK_QUEUE'],
  [ROLE_CODE.LIBRARY_OFFICER]: ['APPROVE_RETURN_TASK', 'VIEW_TASK_QUEUE'],
  [ROLE_CODE.DEAN_OF_STUDENTS_OFFICER]: ['APPROVE_RETURN_TASK', 'VIEW_TASK_QUEUE'],
  [ROLE_CODE.STUDENT_SERVICES_OFFICER]: ['APPROVE_RETURN_TASK', 'VIEW_TASK_QUEUE'],
  [ROLE_CODE.STUDENT_BUSINESS_AFFAIRS_OFFICER]: ['APPROVE_RETURN_TASK', 'VIEW_TASK_QUEUE'],
  [ROLE_CODE.FINANCE_OFFICER]: ['APPROVE_RETURN_TASK', 'VIEW_TASK_QUEUE'],
  [ROLE_CODE.BOOKSTORE_OFFICER]: ['APPROVE_RETURN_TASK', 'VIEW_TASK_QUEUE'],
  [ROLE_CODE.PROPERTY_OFFICER]: ['APPROVE_RETURN_TASK', 'VIEW_TASK_QUEUE'],
  [ROLE_CODE.CAMPUS_POLICE_OFFICER]: [
    'APPROVE_RETURN_TASK',
    'VERIFY_PAYMENT_1',
    'VIEW_STUDENT_PHOTO',
    'VIEW_TASK_QUEUE',
  ],
  [ROLE_CODE.REGISTRAR_OFFICER]: [
    'APPROVE_RETURN_TASK',
    'VERIFY_PAYMENT_2',
    'VIEW_COMPLETED_RECORDS',
    'VIEW_TASK_QUEUE',
  ],
  [ROLE_CODE.COLLEGE_ADMIN]: [
    'MANAGE_COLLEGE_SETTINGS',
    'MANAGE_OFFICES_OFFICERS',
    'MARK_RECORD_FILED',
    'MONITOR_COLLEGE_REQUESTS',
    'PUBLISH_ANNOUNCEMENT_COLLEGE',
    'REASSIGN_TASK',
    'SEND_REMINDER',
    'SUBMIT_PROPOSALS',
    'TRANSFER_RECORDS',
    'VIEW_COMPLETED_RECORDS',
  ],
  [ROLE_CODE.SYSTEM_ADMIN]: [
    'IMPORT_DATA',
    'MANAGE_ACADEMIC_STRUCTURE',
    'MANAGE_COLLEGES',
    'MANAGE_DISPLAY_TITLES',
    'MANAGE_KNOWLEDGE_BASE',
    'MANAGE_KNOWLEDGE_DOCUMENTS',
    'MANAGE_PLATFORM_SETTINGS',
    'MANAGE_PROPOSALS',
    'MANAGE_ROLES_PERMISSIONS',
    'MANAGE_ROLE_ASSIGNMENTS',
    'MANAGE_WORKFLOWS',
    'MONITOR_AGGREGATES',
    'PUBLISH_ANNOUNCEMENT_UNIVERSITY',
    'READ_AUDIT_GLOBAL',
    'VIEW_CHATBOT_USAGE',
  ],
  [ROLE_CODE.KENNEDY_LIBRARY_ADMIN]: ['MANAGE_KENNEDY_STAFF'],
  [ROLE_CODE.CENTRAL_RECORDS]: ['ACKNOWLEDGE_TRANSFER', 'SEARCH_ARCHIVE'],
});

export function getDefaultPermissionsForRole(roleCode) {
  const list = DEFAULT_ROLE_PERMISSION_MAP[roleCode];
  return list ? [...list] : [];
}

export function getPermissionMeta(permissionCode) {
  return PERMISSION_CATALOG[permissionCode] || null;
}
