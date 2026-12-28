import { answerText, MAX_CHANGES, MAX_REQUESTS, TEST_SUMMARY, UNCLEAR_MESSAGE, type GeminiPlan, type QuickAddItem, type QuickAddPlan, type QuickAddAnswer, type QuickAddPlans, type QuickAddReply, type QuickAddResult, type QuickAddTestResult } from '../../shared/quick-add.js';
import { isQuestion } from '../../shared/question.js';
import { geminiEnabled } from '../gemini.js';
import { HttpError } from '../http.js';
import { getPushSender } from '../push/sender.js';
import type { Db } from '../supabase.js';
import { answerPlan, answerQuery, cantAnswer } from './answer.js';
import { countQuestions, hangsOnAnswer, setQuestionAside } from './asks.js';
import { saveBatch } from './batches.js';
import { loadSnapshot, type Snapshot } from './context.js';
import { execute } from './execute.js';
import { notesAfter } from './notes.js';
import { readPlan } from './parse-gemini.js';
import { parseRequests } from './parser.js';
import { readQuestion } from './read-question.js';
import { planRuleRequest, resolveAction } from './resolve.js';
import { clip, summarizeChanges } from './summary.js';

const MAX_ASSUMPTIONS = 3;
const MAX_NOTES = 2;

type Ask = { said: string | null | undefined; plan: () => QuickAddPlan[] };
type Planned = { plans: QuickAddPlan[]; summary: string; headline: string; details: string[]; assumptions: string[]; skipped: string[] };
type Reading = { kind: 'changes'; planned: Planned } | { kind: 'answer'; answered: QuickAddAnswer };

const oneAtATime = () => new HttpError(422, 'Ask one thing at a time. Nothing was added.');
const refuseQuestion = (): never => {
  throw cantAnswer();
};

function geminiAsks(reply: GeminiPlan, snap: Snapshot, text: string): Ask[] {
  return reply.actions.map((action) => ({ said: action.said, plan: () => resolveAction(action, snap, text) }));
}

function ruleAsks(text: string, snap: Snapshot, rulesOnly: boolean, geminiFailed: boolean): Ask[] {
  const classes = snap.classes.map(({ id, name }) => ({ id, name }));
  const aside = setQuestionAside(text);
  const requests = parseRequests(aside?.rest ?? text, snap.now, snap.tz, classes, { geminiFailed });
  return [
    ...requests.map((request) => ({ said: request.said, plan: () => (isQuestion(request.said) ? refuseQuestion() : planRuleRequest(request, snap, rulesOnly)) })),
    ...(aside ? [{ said: aside.question, plan: refuseQuestion }] : []),
  ];
}

function resolveAll(asks: Ask[]): { plans: QuickAddPlan[]; skipped: HttpError[] } {
  const plans: QuickAddPlan[] = [];
  const skipped: HttpError[] = [];
  for (const { said, plan } of asks) {
    try {
      plans.push(...plan());
    } catch (e) {
      if (!(e instanceof HttpError) || asks.length === 1) throw e;
      if (e.status === 409) skipped.push(e);
      else if (e.code === 'unclear' && said) skipped.push(new HttpError(422, `Skipped “${said}”`));
      else throw new HttpError(e.status, said ? `“${said}”: ${e.message}` : e.message);
    }
  }
  return { plans, skipped };
}

function notes(skipped: HttpError[]): string[] {
  const done: string[] = [];
  const other: string[] = [];
  for (const { message, code, subject } of skipped) {
    const name = code === 'already_done' ? subject : undefined;
    if (name) done.push(name);
    else other.push(message);
  }
  return [...(done.length ? [`Already done: ${[...new Set(done)].join(', ')}`] : []), ...new Set(other)].slice(0, MAX_NOTES).map((note) => clip(note));
}

const union = <T>(a: T[] | undefined, b: T[] | undefined) => (a || b ? [...new Set([...(a ?? []), ...(b ?? [])])].sort() : undefined);

function mergePlans(plans: QuickAddPlan[]): QuickAddPlan[] {
  const merged = new Map<string, QuickAddPlan>();
  plans.forEach((plan, i) => {
    let key = `add:${i}`;
    if (plan.action === 'done' || plan.action === 'undone') key = `${plan.action}:${plan.type}:${plan.id}:${plan.date}`;
    else if (plan.action === 'move' || plan.action === 'update') key = `edit:${plan.type}:${plan.id}`;
    else if (plan.action === 'delete') key = `delete:${plan.type}:${plan.id}`;
    const same = merged.get(key);
    if (!same) {
      merged.set(key, plan);
      return;
    }
    if (same.action === 'move' || same.action === 'update') {
      if (plan.action !== 'move' && plan.action !== 'update') return;
      const main = same.action === 'move' && plan.action === 'update' ? same : plan;
      const summary = same.action === 'move' && plan.action === 'move' ? plan.summary : [...new Set([main, main === plan ? same : plan].map((p) => p.summary))].join(' · ');
      const before = { ...plan.before, ...same.before };
      const noteEdits = [...(same.noteEdits ?? []), ...(plan.noteEdits ?? [])];
      const notes = noteEdits.length ? { notes: notesAfter(before.notes ?? null, noteEdits) } : {};
      merged.set(key, { ...main, summary, set: { ...same.set, ...plan.set, ...notes }, before, noteEdits });
      return;
    }
    if ((same.action !== 'done' && same.action !== 'undone') || (plan.action !== 'done' && plan.action !== 'undone')) return;
    const times = union(same.times, plan.times);
    const completionIds = same.action === 'undone' && plan.action === 'undone' ? union(same.completionIds, plan.completionIds) : undefined;
    merged.set(key, { ...same, ...(times ? { times } : {}), ...(completionIds ? { completionIds } : {}) });
  });
  return [...merged.values()];
}

async function planSentence(snap: Snapshot, text: string, rulesOnly: boolean, unread?: HttpError): Promise<Reading> {
  const useGemini = !rulesOnly && geminiEnabled();
  const reply = useGemini ? await readPlan(text, snap) : null;
  const questions = countQuestions(text, snap);
  const answers = reply?.actions.filter((a) => a.op === 'answer') ?? [];
  if (answers.length === 1 && reply?.actions.length === 1) return { kind: 'answer', answered: answerPlan(answers[0], snap) };
  if (questions > 1 || (answers.length > 1 && answers.length === reply?.actions.length)) throw oneAtATime();
  if (questions) throw unread ?? cantAnswer();
  const asks = reply ? geminiAsks(reply, snap, text) : ruleAsks(text, snap, rulesOnly, useGemini);
  if (asks.length > MAX_REQUESTS) throw new HttpError(422, `That’s more than ${MAX_REQUESTS} things at once, so nothing was added. Send them in two goes.`);
  const { plans, skipped } = resolveAll(asks);
  const unique = mergePlans(plans);
  if (!unique.length) throw skipped.find((e) => e.status === 409) ?? new HttpError(422, UNCLEAR_MESSAGE);
  if (unique.length > MAX_CHANGES) throw new HttpError(422, `That’s more than ${MAX_CHANGES} changes at once, so nothing was changed. Send them in two goes.`);
  const { summary, headline, details } = summarizeChanges(unique, snap.today, snap.tz);
  const assumptions = (reply?.assumptions ?? []).map((a) => clip(a.trim())).filter(Boolean).slice(0, MAX_ASSUMPTIONS);
  const skippedNotes = notes(skipped);
  return { kind: 'changes', planned: { plans: unique, summary, headline, details: [...details, ...skippedNotes], assumptions, skipped: skippedNotes } };
}

export async function planQuickAdd(db: Db, userId: string, text: string, { now = new Date(), rulesOnly = false } = {}): Promise<QuickAddPlans> {
  const reading = await planSentence(await loadSnapshot(db, userId, now), text, rulesOnly);
  if (reading.kind === 'answer') return refuseQuestion();
  const { plans, summary, details, assumptions } = reading.planned;
  return { ...plans[0], summary, plans, details, assumptions };
}

/** A sentence queued offline is read as of when it was typed: up to a week back, never in the future. */
export const TYPED_AT_MAX_AGE_MS = 7 * 86_400_000;
export function typedNow(typedAt: string | undefined, now = new Date()): Date {
  const t = typedAt ? new Date(typedAt) : null;
  if (!t || Number.isNaN(t.getTime()) || t > now || now.getTime() - t.getTime() > TYPED_AT_MAX_AGE_MS) return now;
  return t;
}

/** The Shortcut's "test": writes nothing, but sends the same push a real quick add would, so notifications get checked too. */
export async function quickAddTest(userId: string): Promise<QuickAddTestResult> {
  const { reachedApple } = await getPushSender().send(userId, { title: TEST_SUMMARY, body: '', url: '/settings/shortcut' });
  return { action: 'test', summary: TEST_SUMMARY, ...(reachedApple ? {} : { alert: TEST_SUMMARY }) };
}

const STALE_CLAIM_MS = 120_000;
const busy = () => new HttpError(503, 'Still adding that one. Try again in a minute.');

async function claim(db: Db, userId: string, id: string): Promise<QuickAddResult | null> {
  const requests = () => db.from('quick_add_requests');
  const { error } = await requests().insert({ user_id: userId, id });
  if (!error) return null;
  if (error.code !== '23505') throw error;
  const { data, error: readError } = await requests().select('result, created_at').eq('user_id', userId).eq('id', id).maybeSingle();
  if (readError) throw readError;
  if (data?.result) return data.result as unknown as QuickAddResult;
  if (!data || Date.now() - Date.parse(data.created_at) < STALE_CLAIM_MS) throw busy();
  const { data: taken, error: takeError } = await requests().update({ created_at: new Date().toISOString() })
    .eq('user_id', userId).eq('id', id).eq('created_at', data.created_at).is('result', null).select('id');
  if (takeError) throw takeError;
  if (!taken.length) throw busy();
  return null;
}

async function record(db: Db, userId: string, id: string, result: QuickAddResult) {
  const requests = () => db.from('quick_add_requests');
  const [saved] = await Promise.all([
    requests().update({ result }).eq('user_id', userId).eq('id', id),
    requests().delete().eq('user_id', userId).lt('created_at', new Date(Date.now() - TYPED_AT_MAX_AGE_MS).toISOString()),
  ]);
  if (saved.error) console.error('[quick-add] couldn’t keep the answer for a resend', saved.error);
}

function answerAtOnce(text: string, snap: Snapshot): QuickAddAnswer | HttpError | null {
  if (hangsOnAnswer(text)) throw oneAtATime();
  if (!isQuestion(text) && !text.trim().endsWith('?')) return null;
  const query = readQuestion(text, snap);
  return query && !(query instanceof HttpError) ? answerQuery(query, snap) : query;
}

async function deliver(userId: string, answer: QuickAddAnswer, push: boolean): Promise<QuickAddAnswer> {
  if (!push) return answer;
  const { reachedApple } = await getPushSender().send(userId, { title: answer.summary, body: answer.body, url: answer.url });
  return reachedApple ? answer : { ...answer, alert: answerText(answer) };
}

export async function quickAdd(
  db: Db, userId: string, text: string, { now = new Date(), push = true, requestId }: { now?: Date; push?: boolean; requestId?: string } = {},
): Promise<QuickAddReply> {
  const snap = await loadSnapshot(db, userId, now);
  const answered = answerAtOnce(text, snap);
  if (answered && !(answered instanceof HttpError)) return deliver(userId, answered, push);
  const sent = requestId ? await claim(db, userId, requestId) : null;
  if (sent) return sent;
  const release = async () => {
    if (requestId) await db.from('quick_add_requests').delete().eq('user_id', userId).eq('id', requestId);
  };
  let result: QuickAddResult;
  let title: string;
  try {
    const reading = await planSentence(snap, text, false, answered ?? undefined);
    if (reading.kind === 'answer') {
      await release();
      return deliver(userId, reading.answered, push);
    }
    const { plans, summary, headline, details, assumptions, skipped } = reading.planned;
    const { items, undo } = await execute(db, userId, plans, snap);
    const first: QuickAddItem = (items.length === 1 && items[0].action === 'add' ? items[0] : items.find((i) => i.action === 'done'))
      ?? { ...items[0], action: 'done', type: 'class', perOccurrence: true, times: [], filled: [] };
    result = { ...first, summary, items, undo, details, assumptions, skipped };
    title = headline;
  } catch (e) {
    await release();
    throw e;
  }
  const saved = await saveBatch(db, userId, result);
  if (requestId) await record(db, userId, requestId, saved);
  if (!push) return saved;
  const { reachedApple } = await getPushSender().send(userId, { title, body: saved.details.join('\n'), url: pushUrl(saved) });
  return reachedApple ? saved : { ...saved, alert: title };
}

export function pushUrl(result: QuickAddResult): string {
  return result.undoId ? `/?view=day&date=${result.date}&undo=${result.undoId}` : result.url;
}
