import { z } from 'zod';
import { FORM_TYPE_CODE } from '../../config/constants.js';

export const createRequestSchema = z.object({
  typeCode: z.enum(Object.values(FORM_TYPE_CODE)),
});

export const saveDraftSchema = z.object({
  fieldData: z.record(z.any()),
});

export const submitRequestSchema = z.object({
  declarationAccepted: z.literal(true, {
    errorMap: () => ({ message: 'You must accept the declaration before submitting.' }),
  }),
});

export const cancelRequestSchema = z.object({
  reason: z.string().trim().max(500).optional().nullable(),
});

export const resubmitRequestSchema = z.object({
  fieldData: z.record(z.any()).optional().default({}),
  explanation: z.string().trim().max(500).optional().nullable(),
});
