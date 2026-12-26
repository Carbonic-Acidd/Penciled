import { answerOf, request } from './session';

/** Call our /api/* endpoints as the signed-in user. Throws with the server's error message and `status`. */
export async function api<T>(path: string, body?: unknown, asUser?: string): Promise<T> {
  const post = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  return answerOf<T>(await request(path, body === undefined ? {} : post, asUser));
}
