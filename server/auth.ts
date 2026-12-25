import { timingSafeEqual } from 'node:crypto';
import { HttpError } from './http.js';
import { createServiceClient, createUserClient, type Db } from './supabase.js';
import { userIdForToken, type TokenPurpose } from './tokens.js';

export type Auth = { userId: string; db: Db; viaToken: boolean };

function bearer(request: Request): string {
  const header = request.headers.get('authorization') ?? '';
  return header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
}

/**
 * Resolve the caller. A Supabase session JWT gives a client that acts as the user (RLS applies).
 * If `tokenPurpose` is given, a per-user token for that purpose is also accepted; it gives a service
 * client, so every query in server code filters by `userId` explicitly.
 */
export async function authenticate(request: Request, tokenPurpose?: TokenPurpose): Promise<Auth> {
  const token = bearer(request);
  if (!token) throw new HttpError(401, 'Missing bearer token');
  if (token.split('.').length === 3) {
    const db = createUserClient(token);
    const { data, error } = await db.auth.getUser(token);
    if (error || !data.user) throw new HttpError(401, 'Invalid session');
    return { userId: data.user.id, db, viaToken: false };
  }
  if (tokenPurpose) {
    const service = createServiceClient();
    const userId = await userIdForToken(service, tokenPurpose, token);
    if (userId) return { userId, db: service, viaToken: true };
  }
  throw new HttpError(401, 'Invalid token');
}

export function requireCronSecret(request: Request): void {
  const secret = process.env.CRON_SECRET ?? '';
  const given = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from(`Bearer ${secret}`);
  if (!secret || given.length !== expected.length || !timingSafeEqual(given, expected)) throw new HttpError(401, 'Unauthorized');
}
