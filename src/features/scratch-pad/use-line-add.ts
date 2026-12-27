import { useEffect, useSyncExternalStore } from 'react';
import type { QuickAddResult } from '../../../shared/quick-add';
import { undoBatch } from '../../../shared/quick-add-undo';
import { announce } from '../../components/toast';
import { api } from '../../lib/api';
import { notifyDataChanged } from '../../lib/data-events';
import { isNetworkError, isOnline } from '../../lib/online';
import { supabase } from '../../lib/supabase';
import { sameLine, type SentLine } from './line-sentence';

export type LineNote =
  | { kind: 'added'; line: SentLine; result: QuickAddResult; undoing: boolean; error?: string }
  | { kind: 'said'; message: string };

type State = {
  owner?: string;
  sending: SentLine | null;
  added: SentLine[];
  note: LineNote | null;
  missed: { tabId: string; message: string } | null;
};

const EMPTY: State = { sending: null, added: [], note: null, missed: null };
const UNREACHED = 'Couldn’t reach Penciled.';
const KEPT = 'It was changed since, so it stays on the calendar.';
const ALREADY = 'That was already undone.';

let state = EMPTY;
let shown = false;
let requests = new Map<string, string>();
const listeners = new Set<() => void>();

function set(changes: Partial<State>) {
  state = { ...state, ...changes };
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

const undoing = () => state.note?.kind === 'added' && state.note.undoing;
const settledNote = () => (undoing() ? state.note : null);

function claim(owner: string | undefined) {
  if (state.owner === owner) return;
  requests = new Map();
  set({ ...EMPTY, owner });
}

function showing() {
  shown = true;
  set({ missed: null });
  return () => {
    shown = false;
    set({ note: settledNote() });
  };
}

function missed(line: SentLine, what: 'add' | 'undo', reason: string) {
  return shown ? null : { tabId: line.tabId, message: `Couldn’t ${what} “${line.sentence}”: ${reason}` };
}

async function send(line: SentLine, owner: string | undefined, onSend: () => void) {
  claim(owner);
  if (state.sending || undoing()) return;
  const key = `${line.tabId}\n${line.nth}\n${line.sentence}`;
  const requestId = requests.get(key) ?? crypto.randomUUID();
  requests.set(key, requestId);
  set({ sending: line, note: null, missed: null });
  onSend();
  announce('Penciling it in…');
  try {
    const result = await api<QuickAddResult>('/api/quick-add', { text: line.sentence, typedAt: new Date().toISOString(), requestId }, owner);
    if (state.owner !== owner) return;
    requests.delete(key);
    notifyDataChanged();
    set({ sending: null, added: [...state.added, line], note: { kind: 'added', line, result, undoing: false } });
  } catch (e) {
    if (state.owner !== owner) return;
    const message = isNetworkError(e) ? `${UNREACHED} Tap again once you’re online.` : e instanceof Error ? e.message : String(e);
    set({ sending: null, note: { kind: 'said', message }, missed: missed(line, 'add', message) });
  }
}

async function stillThere({ undo }: QuickAddResult) {
  const found = await Promise.all((['events', 'coursework'] as const).map(async (table) => {
    const ids = undo.flatMap((change) => (change.undo === 'delete' && change.table === table ? [change.id] : []));
    if (!ids.length) return false;
    const { data, error } = await supabase.from(table).select('id').in('id', ids);
    return !!error || data.length > 0;
  }));
  return found.includes(true);
}

async function takeBack({ result }: { result: QuickAddResult }) {
  const { failed, message } = await undoBatch(supabase, result);
  if (failed) return { failed, message, kept: true };
  const added = result.undo.some((change) => change.undo === 'delete');
  return { failed, message, kept: added ? await stillThere(result) : !!message && message !== ALREADY };
}

async function undo(onSend: () => void) {
  const { note: batch, owner, sending } = state;
  if (batch?.kind !== 'added' || batch.undoing || sending) return;
  set({ note: { ...batch, undoing: true, error: undefined } });
  onSend();
  const { failed, message, kept } = await takeBack(batch).catch((e: Error) => ({ failed: true, message: e.message, kept: true }));
  if (state.owner !== owner) return;
  if (failed) {
    const error = isOnline() ? message : `${UNREACHED} Tap Undo again once you’re online.`;
    return set({ note: { ...batch, undoing: false, error }, missed: missed(batch.line, 'undo', error) });
  }
  notifyDataChanged();
  set({
    added: kept ? state.added : state.added.filter((l) => !sameLine(l, batch.line)),
    note: { kind: 'said', message: message || (kept ? KEPT : 'Undone.') },
  });
}

export function useLineAdd(userId: string | undefined, onSend: () => void) {
  const all = useSyncExternalStore(subscribe, () => state);
  useEffect(() => {
    if (userId) claim(userId);
  }, [userId]);
  const mine = all.owner === userId ? all : EMPTY;
  return {
    ...mine,
    busy: !!mine.sending || (mine.note?.kind === 'added' && mine.note.undoing),
    send: (line: SentLine) => void send(line, userId, onSend),
    undo: () => void undo(onSend),
    showing,
    dismiss: () => set({ note: settledNote() }),
    seen: () => set({ missed: null }),
  };
}
