import { z } from 'zod';

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM, e.g. 10:00');

export const CreateSlots = z
  .object({
    ownerId: z.uuid().optional(),
    date: z.iso.date(),
    startTime: hhmm,
    durationMin: z.coerce.number().int(), // checked against settings.hiring.slot_durations in the service
    round: z.enum(['FIRST', 'FINAL']).default('FIRST'),
    mode: z.enum(['ON_SITE', 'ONLINE']),
    officeLocationId: z.number().int().positive().optional(),
    meetingUrl: z
      .url({ protocol: /^https$/, hostname: z.regexes.domain })
      .max(1000)
      .optional(),
    circularId: z.uuid().optional(),
    repeatWeeks: z.number().int().min(0).max(26).default(0),
  })
  .refine((v) => (v.mode === 'ON_SITE' ? v.officeLocationId : v.meetingUrl), {
    message: 'On-site needs a location, online needs a meeting link',
    path: ['mode'],
  });

export const CancelSlot = z.object({ series: z.enum(['this', 'following']).default('this') });

export const SlotsQuery = z.object({
  from: z.iso.date(),
  to: z.iso.date(),
  ownerId: z.uuid().optional(),
});
