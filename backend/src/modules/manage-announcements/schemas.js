import { z } from 'zod';

const isoDateString = z
  .string()
  .trim()
  .refine((v) => !Number.isNaN(Date.parse(v)), { message: 'Must be a valid ISO date/time.' });

export const createAnnouncementSchema = z
  .object({
    category: z.enum(['NOTICE', 'DEADLINE']).default('NOTICE'),
    audienceStudents: z.boolean().default(true),
    audienceStaff: z.boolean().default(true),
    isPinned: z.boolean().default(false),
    title: z.string().trim().min(3, 'Title must be at least 3 characters.').max(200),
    body: z.string().trim().min(5, 'Message body must be at least 5 characters.').max(5000),
    publishNow: z.boolean().default(false),
    publishAt: isoDateString.nullable().optional(),
  })
  .refine((data) => data.audienceStudents || data.audienceStaff, {
    message: 'Select at least one audience (Students or Staff).',
    path: ['audienceStudents'],
  });

export const updateAnnouncementSchema = z.object({
  category: z.enum(['NOTICE', 'DEADLINE']).optional(),
  audienceStudents: z.boolean().optional(),
  audienceStaff: z.boolean().optional(),
  isPinned: z.boolean().optional(),
  title: z.string().trim().min(3, 'Title must be at least 3 characters.').max(200).optional(),
  body: z.string().trim().min(5, 'Message body must be at least 5 characters.').max(5000).optional(),
  publishAt: isoDateString.nullable().optional(),
});
