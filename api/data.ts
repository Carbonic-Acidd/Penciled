import { authenticate } from '../server/auth.js';
import { withinBudget } from '../server/budget.js';
import { asUser, isSafeToShow, runQuery, toDbError } from '../server/db.js';
import { handle, HttpError, json, jsonText, readJson } from '../server/http.js';
import { querySchema } from '../shared/db.js';

const QUERY_LIMIT_MS = 5000;

export const POST = handle(async (request) => {
  const { userId } = await authenticate(request);
  const query = await readJson(request, querySchema);
  try {
    return jsonText(await withinBudget(userId, async () => JSON.stringify(await asUser(userId, (sql) => runQuery(sql, query), QUERY_LIMIT_MS)), (text) => text.length));
  } catch (e) {
    if (e instanceof HttpError) throw e;
    const error = toDbError(e);
    if (isSafeToShow(error)) return json({ error: error.message, code: error.code }, error.code === '42501' ? 403 : 400);
    console.error(e);
    return json({ error: 'Something went wrong', code: '' }, 500);
  }
});
