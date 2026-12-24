import { updateProfile } from '../../lib/use-profile';

let last: Promise<unknown> = Promise.resolve();

export function saveNote(scratch_pad: string, userId: string): Promise<void> {
  const next = last.catch(() => {}).then(() => updateProfile({ scratch_pad }, userId));
  last = next;
  return next;
}
