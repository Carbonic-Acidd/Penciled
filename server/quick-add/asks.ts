import { isQuestion } from '../../shared/question.js';
import { stripTrigger } from '../../shared/quick-add.js';
import type { Snapshot } from './context.js';
import { splitRequests } from './split.js';

const COMMAND = /^(?:(?:and|also|then|please|pls)\s+)*(?:add|put|schedule|create|cancel|skip|move|push|delete|remove|mark|remind|finish(?:ed)?|submit(?:ted)?)\b/i;
const DEPENDS = /\s*[?,.;]?\s+(?:and |but )?if (?:so|not|yes|no|i['’]?m|i am|free)\b/i;
const CLAUSE = /\s*[,;.]\s+(?:and\s+|also\s+)?|\s+(?:and|also)\s+/gi;
const IS_MINE = /\b(?:i|my)\b|\?/i;

export function hangsOnAnswer(text: string): boolean {
  const [question, ...rest] = text.split(DEPENDS);
  return rest.length > 0 && isQuestion(question);
}

export function countQuestions(text: string, { now, tz, classes }: Pick<Snapshot, 'now' | 'tz' | 'classes'>): number {
  const pieces = splitRequests(stripTrigger(text), now, tz, classes);
  const questions = pieces.filter(isQuestion).length;
  if (questions === pieces.length) return questions;
  return isQuestion(text) && !pieces.some((piece) => COMMAND.test(piece)) ? 1 : 0;
}

export function setQuestionAside(text: string): { rest: string; question: string } | null {
  if (isQuestion(text)) return null;
  for (const { index, 0: gap } of text.matchAll(CLAUSE)) {
    const question = text.slice(index + gap.length).trim();
    if (IS_MINE.test(question) && isQuestion(question)) return { rest: text.slice(0, index), question };
  }
  return null;
}
