import { z } from 'zod';

export const MIN_PASSWORD = 8;
const MAX_PASSWORD_BYTES = 72;
export const USER_HEADER = 'X-Penciled-User';

export type SignedInUser = { id: string; email: string };

const email = z.string().trim().toLowerCase().max(254).pipe(z.email('That doesn’t look like an email address.'));

export const authRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('sign-in'), email, password: z.string().min(1).max(500) }),
  z.object({
    action: z.literal('sign-up'),
    email,
    password: z.string()
      .min(MIN_PASSWORD, `Use at least ${MIN_PASSWORD} characters for your password.`)
      .refine((p) => new TextEncoder().encode(p).length <= MAX_PASSWORD_BYTES, 'That password is too long. Use 72 characters or fewer.'),
  }),
  z.object({ action: z.literal('sign-out') }),
]);
