import { z } from 'zod';
import { emailSchema } from './auth.js';

export const uuidParam = z.object({ id: z.uuid() });
export const intParam = z.object({ id: z.coerce.number().int().positive() });

export const departmentCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{2,20}$/),
  name: z.string().trim().min(2).max(120),
});
export const departmentUpdateSchema = departmentCreateSchema
  .partial()
  .extend({ isActive: z.boolean().optional() });

export const locationCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  address: z.string().trim().min(2).max(500),
  mapUrl: z.url().max(1000).nullish(),
  isDefault: z.boolean().optional(),
});
export const locationUpdateSchema = locationCreateSchema.partial();

const phone = z
  .string()
  .trim()
  .regex(/^\+[1-9]\d{7,14}$/, 'Use international format, e.g. +8801XXXXXXXXX');
export const userCreateSchema = z.object({
  email: emailSchema,
  name: z.string().trim().min(2).max(120),
  phone: phone.optional(),
});
export const userUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  phone: phone.nullable().optional(),
});
export const userListQuery = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['INVITED', 'ACTIVE', 'DISABLED']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export const userRoleGrantSchema = z.object({
  roleId: z.number().int().positive(),
  departmentId: z.number().int().positive().nullish(),
});
export const userRoleParams = z.object({ id: z.uuid(), userRoleId: z.uuid() });

export const rolePermissionsSchema = z.object({
  permissionKeys: z.array(z.string().min(3).max(60)).max(200),
});

export const delegationCreateSchema = z
  .object({
    delegateId: z.uuid(),
    permissionKeys: z.array(z.string().min(3).max(60)).min(1).max(20),
    startsAt: z.coerce.date(),
    endsAt: z.coerce.date(),
    reason: z.string().trim().min(3).max(300),
  })
  .refine((v) => v.endsAt > v.startsAt, { path: ['endsAt'], message: 'End must be after start' });
