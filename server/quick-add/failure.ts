import { HttpError, json, toHttpError } from '../http.js';
import { getPushSender, type PushMessage } from '../push/sender.js';
import { clip } from './summary.js';

const MAX_TITLE = 120;
const SO_NOTHING = /, so nothing was \w+( \w+)?(?=\.)/;
const SAID = /^“(.+?)”: /;
const MAX_SAID = 30;
const SENTENCE_PROBLEM = 'text: ';

function why({ status, message, code }: HttpError): string {
  if (code === 'no_key') return 'No key was sent. Put Bearer and a space before it in the shortcut.';
  if (status === 401) return 'This key doesn’t work. Make a new one in Penciled’s Settings.';
  if (status === 500) return 'Penciled had a problem. Try again in a minute.';
  if (status !== 400) return message.replace(SO_NOTHING, '').replace(SAID, (_, said: string) => `“${clip(said, MAX_SAID)}”: `);
  return message.startsWith(SENTENCE_PROBLEM) ? message.slice(SENTENCE_PROBLEM.length) : 'Couldn’t read the message.';
}

export function failureMessage(error: HttpError, heard: string): PushMessage {
  return { title: clip(`Failed: ${why(error)}`, MAX_TITLE), body: heard && `“${clip(heard, MAX_TITLE)}”`, url: '/' };
}

export async function answerFailure(err: unknown, userId: string | undefined, heard: string): Promise<Response> {
  const error = toHttpError(err);
  const message = failureMessage(error, heard);
  const { reachedApple } = userId ? await getPushSender().send(userId, message) : { reachedApple: false };
  return json({ error: error.message, ...(reachedApple ? {} : { alert: message.title }) }, error.status);
}
