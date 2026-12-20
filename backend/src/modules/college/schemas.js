import { z } from 'zod';

export const remindOfficeSchema = z.object({
  note: z.string().trim().max(500).optional().nullable(),
});

export const reassignTaskSchema = z.object({
  officerUserId: z.number().int().positive(),
  note: z.string().trim().max(500).optional().nullable(),
});

export const createOfficeSchema = z.object({
  officeTypeId: z.number().int().positive(),
  departmentId: z.number().int().positive().optional().nullable(),
  title: z.string().trim().min(2, 'Office title must be at least 2 characters.').max(160),
});

export const updateOfficeSchema = z.object({
  title: z.string().trim().min(2, 'Office title must be at least 2 characters.').max(160),
  departmentId: z.number().int().positive().optional().nullable(),
});

export const deactivateOfficeSchema = z.object({
  reason: z.string().trim().min(5, 'Please provide a deactivation reason (at least 5 characters).').max(255),
});

export const assignExistingOfficerSchema = z.object({
  userId: z.number().int().positive(),
  officeId: z.number().int().positive(),
  validUntil: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable(),
});

export const removeOfficerAssignmentSchema = z.object({
  reason: z.string().trim().max(255).optional().nullable(),
  replacementUserId: z.number().int().positive().optional().nullable(),
});

export const moveOfficerAssignmentSchema = z.object({
  targetOfficeId: z.number().int().positive(),
  validUntil: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable(),
  replacementUserId: z.number().int().positive().optional().nullable(),
  reason: z.string().trim().max(255).optional().nullable(),
});

export const createOfficerSchema = z.object({
  email: z.string().trim().email().max(160),
  fullName: z.string().trim().min(2).max(160),
  officeId: z.number().int().positive(),
  validUntil: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable(),
});

export const updateOfficerSchema = z.object({
  fullName: z.string().trim().min(2).max(160).optional(),
  officeId: z.number().int().positive().optional(),
  validUntil: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable(),
});

export const updateCollegeSettingsSchema = z.object({
  lostIdFeeAmount: z.number().positive().max(100000).optional(),
  lostIdPaymentAccount: z.string().trim().min(3).max(160).optional(),
  lostIdPaymentInstructions: z.string().trim().min(5).max(500).optional(),
});
