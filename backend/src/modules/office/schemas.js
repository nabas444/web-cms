import { z } from 'zod';

export const approveTaskSchema = z.object({
  internalNote: z.string().trim().max(1000).optional().nullable(),
  checklistAnswers: z
    .array(z.object({ checklistItemId: z.number().int(), isChecked: z.boolean() }))
    .optional()
    .default([]),
});

export const returnTaskSchema = z.object({
  reasonCategoryId: z.number().int().optional().nullable(),
  reason: z.string().trim().min(1, 'A written return reason is required.').max(500),
  internalNote: z.string().trim().max(1000).optional().nullable(),
  correctItemIds: z
    .array(z.number().int())
    .min(1, 'Select at least one item the student must correct.'),
});
