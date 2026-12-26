import { createDb, DbError, type Answer } from '../../shared/db';
import { request } from './session';

export const db = createDb(async (query) => {
  const res = await request(`/api/data?${query.op}=${query.table}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(query) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new DbError(body.error ?? `Request failed (${res.status})`, body.code);
  return body as Answer;
});
