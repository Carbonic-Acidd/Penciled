import { MarkRefused } from '../../lib/save-done';

export const refusedText = (marks: readonly { title: string; done: boolean }[]) => (marks.length === 1
  ? `Couldn’t mark ${marks[0].title} ${marks[0].done ? 'done' : 'not done'}, so it’s back as it was.`
  : `Couldn’t save ${marks.length} items you checked off, so they’re back as they were.`);

export const markFailedText = (title: string, done: boolean, error: unknown) => (error instanceof MarkRefused
  ? refusedText([{ title, done }])
  : `Couldn’t mark ${title} ${done ? 'done' : 'not done'}. Check your connection and try again.`);
