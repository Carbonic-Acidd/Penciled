import { useEffect, useState, useSyncExternalStore } from 'react';
import { Toast } from '../../components/toast';
import { MarkRefused } from '../../lib/save-done';
import { dismissRefused, useRefusedMarks } from '../../lib/waiting-marks';

const refusedText = (marks: readonly { title: string; done: boolean }[]) => (marks.length === 1
  ? `Couldn’t mark ${marks[0].title} ${marks[0].done ? 'done' : 'not done'}, so it’s back as it was.`
  : `Couldn’t save ${marks.length} items you checked off, so they’re back as they were.`);

const markFailedText = (title: string, done: boolean, error: unknown) => (error instanceof MarkRefused
  ? refusedText([{ title, done }])
  : `Couldn’t mark ${title} ${done ? 'done' : 'not done'}. Check your connection and try again.`);

let message = '';
const listeners = new Set<() => void>();
const say = (text: string) => {
  message = text;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

export const sayMarkFailed = (title: string, done: boolean, error: unknown) => say(markFailedText(title, done, error));

export function MarkTrouble() {
  const text = useSyncExternalStore(subscribe, () => message);
  const refused = useRefusedMarks();
  const [close] = useState(() => () => say(''));
  useEffect(() => {
    if (!refused.length) return;
    say(refusedText(refused));
    dismissRefused();
  }, [refused]);
  useEffect(() => close, [close]);
  return text ? <Toast key={text} onClose={close}><span>{text}</span></Toast> : null;
}
