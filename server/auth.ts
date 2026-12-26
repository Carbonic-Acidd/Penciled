import { USER_HEADER } from '../shared/auth.js';
import { userDb, type Db } from './db.js';
import { HttpError } from './http.js';
import { sessionUser } from './sessions.js';
import { userIdForToken, type TokenPurpose } from './tokens.js';

export type Auth = { userId: string; db: Db; viaToken: boolean };

function bearer(request: Request): string {
  const header = request.headers.get('authorization') ?? '';
  return header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
}

export async function authenticate(request: Request, tokenPurpose?: TokenPurpose): Promise<Auth> {
  const token = bearer(request);
  if (token) {
    const userId = tokenPurpose ? await userIdForToken(tokenPurpose, token) : null;
    if (!userId) throw new HttpError(401, 'Invalid token');
    return { userId, db: userDb(userId), viaToken: true };
  }
  const user = await sessionUser(request);
  if (!user) throw new HttpError(401, 'Sign in again.');
  if (request.headers.get(USER_HEADER) !== user.id) throw new HttpError(401, 'Signed in as someone else.');
  return { userId: user.id, db: userDb(user.id), viaToken: false };
}
