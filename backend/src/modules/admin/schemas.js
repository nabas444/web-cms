import { z } from 'zod';

export const createCollegeSchema = z.object({
  code: z.string().trim().min(2).max(20),
  name: z.string().trim().min(3).max(160),
  campus: z.string().trim().min(2).max(60),
  unitType: z.enum(['COLLEGE', 'INSTITUTE', 'SCHOOL']).optional().default('COLLEGE'),
});

export const updateCollegeSchema = z.object({
  code: z.string().trim().min(2).max(20).optional(),
  name: z.string().trim().min(3).max(160).optional(),
  campus: z.string().trim().min(2).max(60).optional(),
  unitType: z.enum(['COLLEGE', 'INSTITUTE', 'SCHOOL']).optional(),
  confirmRecode: z.boolean().optional().default(false),
  reason: z.string().trim().max(500).optional().nullable(),
});

export const createDepartmentStandaloneSchema = z.object({
  collegeId: z.number().int().positive(),
  name: z.string().trim().min(2).max(160),
});

export const updateDepartmentSchema = z.object({
  collegeId: z.number().int().positive().optional(),
  name: z.string().trim().min(2).max(160).optional(),
  reason: z.string().trim().max(500).optional().nullable(),
});

export const createProgramStandaloneSchema = z.object({
  collegeId: z.number().int().positive(),
  schoolUnitId: z.number().int().positive().optional().nullable(),
  departmentId: z.number().int().positive().optional().nullable(),
  name: z.string().trim().min(2).max(255),
  programCode: z.string().trim().max(40).optional().nullable(),
  level: z.enum(['UNDERGRADUATE', 'GRADUATE']),
  qualificationCode: z.string().trim().max(40).optional().nullable(),
  modality: z.enum(['REGULAR', 'EVENING']),
  track: z.string().trim().max(80).optional().nullable(),
  durationYears: z.number().positive().max(12).optional().nullable(),
});

export const updateProgramSchema = z.object({
  collegeId: z.number().int().positive().optional(),
  schoolUnitId: z.number().int().positive().optional().nullable(),
  departmentId: z.number().int().positive().optional().nullable(),
  name: z.string().trim().min(2).max(255).optional(),
  programCode: z.string().trim().max(40).optional().nullable(),
  level: z.enum(['UNDERGRADUATE', 'GRADUATE']).optional(),
  qualificationCode: z.string().trim().max(40).optional().nullable(),
  modality: z.enum(['REGULAR', 'EVENING']).optional(),
  track: z.string().trim().max(80).optional().nullable(),
  durationYears: z.number().positive().max(12).optional().nullable(),
  confirmRecode: z.boolean().optional().default(false),
  reason: z.string().trim().max(500).optional().nullable(),
});

export const academicStatusChangeSchema = z.object({
  status: z.enum(['ACTIVE', 'INACTIVE']),
  reason: z.string().trim().max(500).optional().nullable(),
});

export const academicBulkStatusSchema = z.object({
  entityType: z.enum(['college', 'department', 'program']),
  ids: z.array(z.number().int().positive()).min(1).max(100),
  status: z.enum(['ACTIVE', 'INACTIVE']),
  reason: z.string().trim().max(500).optional().nullable(),
});

export const createCollegeAdminSchema = z.object({
  email: z.string().trim().email().max(160),
  fullName: z.string().trim().min(2).max(160),
  validUntil: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable(),
});

export const createDepartmentSchema = z.object({
  name: z.string().trim().min(2).max(160),
});

export const createProgramSchema = z.object({
  schoolUnitId: z.number().int().positive().optional().nullable(),
  departmentId: z.number().int().positive().optional().nullable(),
  name: z.string().trim().min(2).max(160),
  level: z.enum(['UNDERGRADUATE', 'GRADUATE']),
  qualificationCode: z.string().trim().max(40).optional().nullable(),
  modality: z.enum(['REGULAR', 'EVENING']),
  track: z.string().trim().max(80).optional().nullable(),
});

export const createStaffUserSchema = z.object({
  email: z.string().trim().email().max(160),
  fullName: z.string().trim().min(2).max(160),
});

export const assignRoleSchema = z.object({
  userId: z.number().int().positive(),
  roleId: z.number().int().positive(),
  scopeType: z.enum(['GLOBAL', 'COLLEGE', 'OFFICE', 'CROSS_COLLEGE']),
  collegeId: z.number().int().positive().optional().nullable(),
  officeId: z.number().int().positive().optional().nullable(),
  validUntil: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable(),
});

export const setDisplayTitleSchema = z.object({
  title: z.string().trim().min(2).max(160),
});

export const updateRolePermissionsSchema = z.object({
  permissions: z.array(z.string().trim().min(1).max(60)).max(100),
  permissionsVersion: z.number().int().positive(),
  reason: z.string().trim().max(500).optional().nullable(),
});

export const resetRolePermissionsSchema = z.object({
  permissionsVersion: z.number().int().positive(),
  reason: z.string().trim().max(500).optional().nullable(),
});

export const updateWorkflowDraftSchema = z.object({
  changeNote: z.string().trim().max(500).optional().nullable(),
  stages: z
    .array(
      z.object({
        sequenceNo: z.number().int().min(1),
        officeTypeId: z.number().int().positive(),
        responsibleRoleId: z.number().int().positive(),
        conditionType: z.enum(['ALWAYS', 'STUDENT_FLAG']).default('ALWAYS'),
        conditionField: z.string().max(40).optional().nullable(),
        conditionValue: z.string().max(10).optional().nullable(),
        isMandatory: z.boolean().default(true),
        isLockedLast: z.boolean().default(false),
        titleEn: z.string().max(160).optional().nullable(),
        studentHintEn: z.string().max(255).optional().nullable(),
      })
    )
    .min(1),
});

export const createCrossCollegeScopeSchema = z.object({
  officeId: z.number().int().positive(),
  formTypeId: z.number().int().positive(),
  officeTypeId: z.number().int().positive(),
  appliesTo: z.enum(['ALL_COLLEGES', 'CAMPUS']),
  campus: z.string().trim().max(60).optional().nullable(),
});

export const updatePlatformSettingsSchema = z.object({
  activeYear: z.number().int().min(2020).max(2100).optional(),
  activeSemesterLabel: z.string().trim().min(2).max(60).optional(),
  withdrawalDeadline: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  reminderAfterDays: z.number().int().min(1).max(30).optional(),
  overdueAfterDays: z.number().int().min(2).max(60).optional(),
  emailRetryLimit: z.number().int().min(1).max(10).optional(),
  lostIdFeeAmount: z.number().positive().max(100000).optional(),
  lostIdPaymentAccount: z.string().trim().min(3).max(160).optional(),
  chatbotEnabled: z.boolean().optional(),
  chatbotPerStudentPerMinute: z.number().int().min(1).max(60).optional(),
  chatbotPerStudentPerDay: z.number().int().min(1).max(500).optional(),
  chatbotRetentionDays: z.number().int().min(7).max(3650).optional(),
});

export const createAdminUserSchema = z.object({
  roleGroup: z.enum(['STUDENT', 'OFFICER', 'COLLEGE_ADMIN', 'SYSTEM_ADMIN']),
  fullName: z.string().trim().min(2).max(160),
  email: z.string().trim().email().max(160),
  phone: z.string().trim().max(30).optional().nullable(),
  sendInvite: z.boolean().optional().default(true),
  studentNumber: z.string().trim().max(30).optional().nullable(),
  collegeId: z.number().int().positive().optional().nullable(),
  schoolUnitId: z.number().int().positive().optional().nullable(),
  departmentId: z.number().int().positive().optional().nullable(),
  programId: z.number().int().positive().optional().nullable(),
  level: z.enum(['UNDERGRADUATE', 'GRADUATE']).optional().nullable(),
  qualificationCode: z.string().trim().max(40).optional().nullable(),
  modality: z.enum(['REGULAR', 'EVENING']).optional().nullable(),
  deliveryModalityCode: z.string().trim().max(40).optional().nullable(),
  scheduleCode: z.string().trim().max(40).optional().nullable(),
  termCategoryCode: z.string().trim().max(40).optional().nullable(),
  studentPopulationCode: z.string().trim().max(40).optional().nullable(),
  admissionPathwayCode: z.string().trim().max(40).optional().nullable(),
  programArrangementCode: z.string().trim().max(40).optional().nullable(),
  yearClass: z.number().int().min(1).max(8).optional().nullable(),
  sponsorshipStatus: z.enum(['GOVERNMENT_SPONSORED', 'SELF_SPONSORED', 'FOREIGN']).optional().nullable(),
  academicStatus: z.enum(['ACTIVE', 'DROPPED', 'WITHDRAWN', 'GRADUATED', 'LEFT']).optional().nullable(),
  officeId: z.number().int().positive().optional().nullable(),
});

export const updateAdminUserSchema = z.object({
  fullName: z.string().trim().min(2).max(160).optional(),
  phone: z.string().trim().max(30).optional().nullable(),
  studentNumber: z.string().trim().max(30).optional().nullable(),
  collegeId: z.number().int().positive().optional().nullable(),
  schoolUnitId: z.number().int().positive().optional().nullable(),
  departmentId: z.number().int().positive().optional().nullable(),
  programId: z.number().int().positive().optional().nullable(),
  level: z.enum(['UNDERGRADUATE', 'GRADUATE']).optional().nullable(),
  qualificationCode: z.string().trim().max(40).optional().nullable(),
  modality: z.enum(['REGULAR', 'EVENING']).optional().nullable(),
  deliveryModalityCode: z.string().trim().max(40).optional().nullable(),
  scheduleCode: z.string().trim().max(40).optional().nullable(),
  termCategoryCode: z.string().trim().max(40).optional().nullable(),
  studentPopulationCode: z.string().trim().max(40).optional().nullable(),
  admissionPathwayCode: z.string().trim().max(40).optional().nullable(),
  programArrangementCode: z.string().trim().max(40).optional().nullable(),
  yearClass: z.number().int().min(1).max(8).optional().nullable(),
  sponsorshipStatus: z.enum(['GOVERNMENT_SPONSORED', 'SELF_SPONSORED', 'FOREIGN']).optional().nullable(),
  academicStatus: z.enum(['ACTIVE', 'DROPPED', 'WITHDRAWN', 'GRADUATED', 'LEFT']).optional().nullable(),
});

export const changeUserRoleSchema = z.object({
  roleGroup: z.enum(['STUDENT', 'OFFICER', 'COLLEGE_ADMIN', 'SYSTEM_ADMIN']),
  studentNumber: z.string().trim().max(30).optional().nullable(),
  collegeId: z.number().int().positive().optional().nullable(),
  schoolUnitId: z.number().int().positive().optional().nullable(),
  departmentId: z.number().int().positive().optional().nullable(),
  programId: z.number().int().positive().optional().nullable(),
  level: z.enum(['UNDERGRADUATE', 'GRADUATE']).optional().nullable(),
  qualificationCode: z.string().trim().max(40).optional().nullable(),
  modality: z.enum(['REGULAR', 'EVENING']).optional().nullable(),
  deliveryModalityCode: z.string().trim().max(40).optional().nullable(),
  scheduleCode: z.string().trim().max(40).optional().nullable(),
  termCategoryCode: z.string().trim().max(40).optional().nullable(),
  studentPopulationCode: z.string().trim().max(40).optional().nullable(),
  admissionPathwayCode: z.string().trim().max(40).optional().nullable(),
  programArrangementCode: z.string().trim().max(40).optional().nullable(),
  yearClass: z.number().int().min(1).max(8).optional().nullable(),
  sponsorshipStatus: z.enum(['GOVERNMENT_SPONSORED', 'SELF_SPONSORED', 'FOREIGN']).optional().nullable(),
  academicStatus: z.enum(['ACTIVE', 'DROPPED', 'WITHDRAWN', 'GRADUATED', 'LEFT']).optional().nullable(),
  officeId: z.number().int().positive().optional().nullable(),
  reason: z.string().trim().max(500).optional().nullable(),
});

export const removeUserAccountSchema = z.object({
  reason: z.string().trim().min(5, 'Please provide a reason (at least 5 characters).').max(500),
  confirmEmail: z.string().trim().email().max(160),
});

export const restoreUserAccountSchema = z.object({
  reason: z.string().trim().min(5, 'Please provide a reason (at least 5 characters).').max(500),
  restorePreviousRole: z.boolean().optional().default(true),
});

export const changeUserStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED', 'INACTIVE']),
  reason: z.string().trim().max(500).optional().nullable(),
});

export const resetUserAccessSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export const bulkUserActionSchema = z.object({
  action: z.enum(['SUSPEND', 'REACTIVATE', 'CHANGE_COLLEGE']),
  userIds: z.array(z.number().int().positive()).min(1).max(200),
  reason: z.string().trim().max(500).optional().nullable(),
  collegeId: z.number().int().positive().optional().nullable(),
});

export const commitUserImportSchema = z.object({
  onExisting: z.enum(['SKIP', 'UPDATE']).default('SKIP'),
  confirmSystemAdminChanges: z.boolean().optional().default(false),
});

export const updateEmailDeliverabilitySchema = z.object({
  status: z.enum(['DELIVERABLE', 'FLAGGED_FAKE', 'BOUNCED', 'COMPLAINED']),
  note: z.string().trim().max(255).optional().nullable(),
});

export const createAdminOfficeSchema = z
  .object({
    scopeType: z.enum(['COLLEGE', 'CROSS_COLLEGE']).optional().default('COLLEGE'),
    collegeId: z.number().int().positive().optional().nullable(),
    officeTypeId: z.number().int().positive(),
    departmentId: z.number().int().positive().optional().nullable(),
    title: z.string().trim().min(2, 'Office title must be at least 2 characters.').max(160),
    isLockedByAdmin: z.boolean().optional().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.scopeType === 'COLLEGE' && !data.collegeId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['collegeId'],
        message: 'Select a college for a college-scoped office.',
      });
    }
  });

export const updateAdminOfficeSchema = z.object({
  scopeType: z.enum(['COLLEGE', 'CROSS_COLLEGE']).optional(),
  collegeId: z.number().int().positive().optional().nullable(),
  officeTypeId: z.number().int().positive().optional(),
  title: z.string().trim().min(2).max(160).optional(),
  departmentId: z.number().int().positive().optional().nullable(),
  isLockedByAdmin: z.boolean().optional(),
});

export const deactivateAdminOfficeSchema = z.object({
  reason: z.string().trim().min(5, 'Please provide a deactivation reason (at least 5 characters).').max(255),
});

export const assignAdminOfficeOfficerSchema = z.object({
  userId: z.number().int().positive(),
  validUntil: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable(),
  assignmentMode: z.enum(['ADD', 'TRANSFER']).optional().default('ADD'),
  replaceAssignmentIds: z.array(z.number().int().positive()).optional().nullable(),
  reason: z.string().trim().max(255).optional().nullable(),
});

export const removeAdminOfficeOfficerSchema = z.object({
  reason: z.string().trim().max(255).optional().nullable(),
  replacementUserId: z.number().int().positive().optional().nullable(),
});

export const moveAdminOfficeOfficerSchema = z.object({
  targetOfficeId: z.number().int().positive(),
  validUntil: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable(),
  replacementUserId: z.number().int().positive().optional().nullable(),
  reason: z.string().trim().max(255).optional().nullable(),
});

export const crossCollegeRuleSchema = z.object({
  officeId: z.number().int().positive(),
  officeTypeId: z.number().int().positive(),
  formTypeId: z.number().int().positive(),
  appliesTo: z.enum(['ALL_COLLEGES', 'CAMPUS']),
  campus: z.string().trim().max(60).optional().nullable(),
});

export const crossCollegeRuleStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'INACTIVE']),
});

export const setupKennedyRulesSchema = z.object({
  dryRun: z.boolean().optional().default(true),
  officeId: z.number().int().positive().optional().nullable(),
});

export const previewWorkflowRouteSchema = z.object({
  collegeId: z.number().int().positive(),
  departmentId: z.number().int().positive().optional().nullable(),
  programId: z.number().int().positive().optional().nullable(),
  isForeign: z.boolean().optional().default(false),
  sponsorshipStatus: z
    .enum(['GOVERNMENT_SPONSORED', 'SELF_SPONSORED', 'FOREIGN'])
    .optional()
    .nullable(),
  workflowId: z.number().int().positive().optional().nullable(),
});

export const createWorkflowDraftSchema = z.object({
  sourceWorkflowId: z.number().int().positive().optional().nullable(),
});

export const updateWorkflowDraftStagesSchema = z.object({
  stages: z
    .array(
      z.object({
        officeTypeId: z.number().int().positive(),
        responsibleRoleId: z.number().int().positive(),
        conditionType: z.enum(['ALWAYS', 'STUDENT_FLAG']).optional().default('ALWAYS'),
        conditionField: z.string().trim().max(40).optional().nullable(),
        conditionValue: z.string().trim().max(10).optional().nullable(),
        isMandatory: z.boolean().optional().default(true),
        isLockedLast: z.boolean().optional().default(false),
        customTitle: z.string().trim().max(160).optional().nullable(),
      })
    )
    .min(1)
    .max(20),
});

export const publishWorkflowDraftSchema = z.object({
  changeNote: z.string().trim().min(5, 'Provide a change note (at least 5 characters).').max(500),
  confirmUnreadyColleges: z.boolean().optional().default(false),
});
