import { useCallback, useEffect, useRef, useState } from 'react';
import { todayIn } from '../../../shared/time';
import { formatDateTime, formatTime } from '../../lib/format';
import { useOnline } from '../../lib/online';
import { holdBack, letGo, putBackWaiting, removeWaiting, rewrite, useOutbox, useSendingId, type Queued, type WaitingChange } from '../../lib/outbox';

export const WAITING_CHANGED = 'penciled:waiting-changed';
const sendWhatIsReady = () => window.dispatchEvent(new Event(WAITING_CHANGED));

export type WaitingRow =
  | { kind: 'waiting' | 'sending' | 'removed'; add: Queued }
  | { kind: 'editing'; add: Queued; draft: string };

type Draft = { kept: false } | { kept: true; id?: string };

const oneLine = (text: string) => text.replace(/\s*\r?\n\s*/g, ' ');

export function typedWhen(add: Queued, tz: string, now = new Date()): string {
  const typedAt = new Date(add.typedAt);
  return `Typed ${todayIn(tz, typedAt) === todayIn(tz, now) ? formatTime(typedAt, tz) : formatDateTime(typedAt, tz)}`;
}

export function waitingRows({ waiting, removed, sendingId, editing }: {
  waiting: readonly Queued[];
  removed: readonly Queued[];
  sendingId: string | undefined;
  editing: { id: string; draft: string } | null;
}): WaitingRow[] {
  const rows = waiting.map((add): WaitingRow => {
    if (add.id === sendingId) return { kind: 'sending', add };
    if (add.id === editing?.id) return { kind: 'editing', add, draft: editing.draft };
    return { kind: 'waiting', add };
  });
  const stillOut = removed.filter((add) => !waiting.some((q) => q.id === add.id));
  return [...rows, ...stillOut.map((add): WaitingRow => ({ kind: 'removed', add }))].sort((a, b) => a.add.typedAt.localeCompare(b.add.typedAt));
}

const countOf = (n: number) => (n === 0 ? 'Nothing is waiting.' : `${n} quick add${n === 1 ? '' : 's'} waiting.`);

export function useWaitingAdds(onClose: () => void) {
  const waiting = useOutbox();
  const sendingId = useSendingId();
  const online = useOnline();
  const [removed, setRemoved] = useState<readonly Queued[]>([]);
  const [editing, setEditing] = useState<{ id: string; draft: string } | null>(null);
  const [problem, setProblem] = useState('');
  const [said, setSaid] = useState('');
  const [focusId, setFocusId] = useState<string | null>(null);
  const heldId = useRef<string | null>(null);

  const release = useCallback(() => {
    if (!heldId.current) return;
    letGo(heldId.current);
    heldId.current = null;
    sendWhatIsReady();
  }, []);
  const latestEdit = useRef(editing);
  useEffect(() => {
    latestEdit.current = editing;
  }, [editing]);
  useEffect(() => () => {
    const edit = latestEdit.current;
    const text = edit?.draft.trim();
    if (heldId.current && edit && text) void rewrite(edit.id, text).then(release, release);
    else release();
  }, [release]);
  const saving = useRef<Promise<Draft> | null>(null);
  const busy = useRef(new Set<string>());

  function tellWhyNot(change: Exclude<WaitingChange, { kind: 'saved' }>) {
    setProblem({
      sending: 'That one is being added right now, so it can’t change here.',
      gone: 'That one already went in. Change it on the calendar.',
      failed: 'Couldn’t save that on this device. Try again.',
    }[change.kind]);
  }

  function keepDraft(): Promise<Draft> {
    saving.current ??= writeDraft().finally(() => (saving.current = null));
    return saving.current;
  }

  async function writeDraft(): Promise<Draft> {
    if (!editing) return { kept: true };
    const { id, draft } = editing;
    const text = draft.trim();
    if (!text || waiting.find((q) => q.id === id)?.text === text) {
      release();
      return { kept: true, id };
    }
    const change = await rewrite(id, text);
    if (change.kind === 'failed') {
      tellWhyNot(change);
      return { kept: false };
    }
    release();
    if (change.kind !== 'saved') {
      tellWhyNot(change);
      return { kept: true };
    }
    setSaid(`Changed to “${text}”.`);
    return { kept: true, id: change.add.id };
  }

  async function saveEdit() {
    if (!editing?.draft.trim()) return;
    setProblem('');
    const draft = await keepDraft();
    if (!draft.kept) return;
    setEditing((now) => (now?.id === editing.id ? null : now));
    if (draft.id) setFocusId(draft.id);
  }

  function cancelEdit() {
    if (!editing) return;
    release();
    setEditing(null);
    setFocusId(editing.id);
  }

  async function startEdit(id: string) {
    setProblem('');
    setFocusId(null);
    if (!(await keepDraft()).kept) return;
    const add = waiting.find((q) => q.id === id);
    if (!add || !holdBack(id)) {
      setEditing(null);
      return tellWhyNot({ kind: add ? 'sending' : 'gone' });
    }
    heldId.current = id;
    setEditing({ id, draft: add.text });
  }

  async function remove(id: string) {
    if (busy.current.has(id)) return;
    busy.current.add(id);
    setProblem('');
    setFocusId(null);
    const change = await removeWaiting(id).finally(() => busy.current.delete(id));
    if (change.kind !== 'saved') return tellWhyNot(change);
    sendWhatIsReady();
    setRemoved((list) => [...list, change.add]);
    setSaid(`Removed “${change.add.text}”.`);
    setFocusId(id);
  }

  async function undoRemove(add: Queued) {
    if (busy.current.has(add.id)) return;
    busy.current.add(add.id);
    setProblem('');
    setFocusId(null);
    const back = await putBackWaiting(add).finally(() => busy.current.delete(add.id));
    if (!back) return tellWhyNot({ kind: 'failed' });
    setRemoved((list) => list.filter((q) => q.id !== add.id));
    sendWhatIsReady();
    setSaid(`“${add.text}” is waiting again.`);
    setFocusId(back.id);
  }

  async function close() {
    if ((await keepDraft()).kept) onClose();
  }

  return {
    rows: waitingRows({ waiting, removed, sendingId, editing }),
    waitingCount: waiting.length,
    online,
    problem,
    status: `${said} ${countOf(waiting.length)}`.trim(),
    focusId,
    startEdit,
    setDraft: (draft: string) => !saving.current && setEditing((now) => now && { ...now, draft: oneLine(draft) }),
    saveEdit,
    cancelEdit,
    remove,
    undoRemove,
    close,
  };
}
