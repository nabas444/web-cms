import { z } from 'zod';

export const PROPOSAL_TYPES = ['USER_DEACTIVATION', 'OFFICE_DEACTIVATION', 'STUDENT_REPORT'];

export const STUDENT_REPORT_CATEGORIES = [
  'WRONG_COLLEGE_OR_DEPARTMENT',
  'DUPLICATE_ACCOUNT',
  'INVALID_STUDENT_ID',
  'ACADEMIC_STATUS_ISSUE',
  'OTHER',
];

export const createCollegeProposalSchema = z
  .object({
    proposalType: z.enum(PROPOSAL_TYPES),
    targetUserId: z.number().int().positive().optional().nullable(),
    targetOfficeId: z.number().int().positive().optional().nullable(),
    category: z.enum(STUDENT_REPORT_CATEGORIES).optional().nullable(),
    reason: z
      .string()
      .trim()
      .min(10, 'Please provide a clear reason (at least 10 characters).')
      .max(1000),
  })
  .superRefine((data, ctx) => {
    if (
      (data.proposalType === 'USER_DEACTIVATION' || data.proposalType === 'STUDENT_REPORT') &&
      !data.targetUserId
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['targetUserId'],
        message: 'A target user is required.',
      });
    }
    if (data.proposalType === 'OFFICE_DEACTIVATION' && !data.targetOfficeId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['targetOfficeId'],
        message: 'A target office is required.',
      });
    }
    if (data.proposalType === 'STUDENT_REPORT' && !data.category) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['category'],
        message: 'Select a report category.',
      });
    }
  });

export const decideAdminProposalSchema = z
  .object({
    decision: z.enum(['APPROVED', 'DECLINED']),
    note: z.string().trim().max(1000).optional().nullable(),
  })
  .superRefine((data, ctx) => {
    if (data.decision === 'DECLINED' && (!data.note || data.note.trim().length < 5)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['note'],
        message: 'Please provide a short note explaining why this item was declined (at least 5 characters).',
      });
    }
  });
