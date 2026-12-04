import { z } from 'zod';

const note = (min) => z.string().trim().min(min).max(2000);

export const ChoiceBody = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('TAKE_INTERVIEW'), note: note(0).optional() }),
  z.object({ outcome: z.literal('REJECT'), note: note(5) }),
]);
export const FinalBody = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('SELECT'), note: note(0).optional() }),
  z.object({ outcome: z.literal('REJECT'), note: note(5) }),
]);
