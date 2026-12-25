import { trackedFetch } from './online';
import { supabase } from './supabase';

/** Call our /api/* endpoints as the signed-in user. Throws with the server's error message and `status`. */
export async function api<T>(path: string, body?: unknown, asUser?: string): Promise<T> {
  const { data } = await supabase.auth.getSession();
  if (asUser !== undefined && data.session?.user.id !== asUser) throw Object.assign(new Error('Signed in as someone else.'), { status: 401 });
  const res = await trackedFetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}`, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error ?? `Request failed (${res.status})`), { status: res.status });
  return json as T;
}
