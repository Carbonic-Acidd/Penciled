import { readPlainly } from '../../shared/question.js';
import { HttpError } from '../http.js';
import { readTime, type AskedTime } from './asked-time.js';
import type { Snapshot } from './context.js';
import { findSubjects, type Subject } from './find-entries.js';
import { normalizeWords } from './parse-rule.js';
import { clip } from './summary.js';

export type Asks = 'when' | 'where' | 'whether' | 'canceled';
type About = { about: string; subjects: Subject[] | null };
export type Query =
  | About & { kind: 'agenda'; time: AskedTime | null; classesOnly: boolean; edge: 'first' | 'last' | null; past: boolean }
  | About & { kind: 'due'; time: AskedTime | null; work: string; past: boolean }
  | About & { kind: 'next'; thing: string; isWhere: boolean }
  | { kind: 'free'; time: AskedTime | null; past: boolean }
  | About & { kind: 'when'; time: AskedTime | null; asks: Asks; past: boolean };

const WORK = '(?<work>home ?works?|hws?|hmwk|hwk|assignments?|(?:school ?|course ?)work|(?:final |midterm )?exams?|midterms?|finals?|tests?|quiz(?:zes)?|projects?|essays?|papers?|psets?|problem sets?|lab reports?|deadlines?)';
const CLASSES = '(?:class|classes|clases|school|lectures?)';
const HAVE = '(?:(?:do|did|will) (?:i|we) (?:still |even |actually |already )?have|is there|are there)';
const TO_DO = '(?: (?:else|going(?: on)?|planned|scheduled|coming up|happening|left|up|on (?:my|the) (?:calendar|schedule|agenda|plate|planner)|on|to do))*';
const DUE = '(?: (?:is|are|to (?:do|finish|turn in|submit|hand in)|left|coming up|still|due))*';
const ABOUT = '(?: (?:for|in|with|about|from) (?<about>.+))?';
const IS = '(?:is|are|was|were|does|do|did|will)';

type Needs = 'day' | 'mark';
type Rule = { pattern: string; needs?: Needs[]; kind: 'agenda' | 'classes' | 'due' | 'free' };
const RULES: Rule[] = [
  { kind: 'due', pattern: `(?:what|which)(?: all| else| other)?(?: ${WORK})? (?:is|are|was|were)(?: still| all)? due${ABOUT}` },
  { kind: 'due', pattern: `(?:what is my|what are my|(?:what|which|how much|how many)(?: other)?) (?:${WORK}|(?:things?|stuff)(?= .*due))(?: ${HAVE}| i have)?${DUE}${ABOUT}` },
  { kind: 'due', pattern: `(?:when|what time) are(?: my| the)? ${WORK}${DUE}` },
  { kind: 'due', pattern: `what(?: else| all)? (?:${HAVE}|i have|do i need) (?:due|to (?:turn in|submit|hand in|finish))${ABOUT}` },
  { kind: 'due', pattern: `(?:${HAVE}(?: any| some| much| an?)?|is any|is|are|any) ${WORK}${DUE}${ABOUT}` },
  { kind: 'due', pattern: `(?:${HAVE} |is )?(?:anything|something|stuff)(?: else)?(?: is)? (?:due|to (?:turn in|submit|hand in))${ABOUT}` },
  { kind: 'classes', pattern: `(?:${HAVE}(?: any| a)?|which|how many|what|any)(?: of my)? ${CLASSES}(?: ${HAVE}| i have)?` },
  { kind: 'classes', pattern: `(?:(?:what|when|what time|where) (?:is|are|does|do) )?my(?: (?<edge>first|last))? ${CLASSES}(?: start| starts| end| ends| over| canceled)?` },
  { kind: 'classes', pattern: `(?:when|what time|where) (?:is|are|do i have|does)(?: (?<edge>first|last))? ${CLASSES}(?: start| end| over)?` },
  { kind: 'classes', needs: ['day', 'mark'], pattern: `(?:got )?${CLASSES}` },
  { kind: 'classes', needs: ['day'], pattern: `(?:which|what) ${CLASSES} (?:is|are)` },
  { kind: 'classes', pattern: `(?:is|are|was|were|has)(?: my)? ${CLASSES}(?: been)? canceled` },
  { kind: 'agenda', pattern: `what(?: all| else)? (?:${HAVE}|i have|i am doing|(?:am|are|was|were) (?:i|we) (?:doing|up to)|did i do)${TO_DO}${ABOUT}` },
  { kind: 'agenda', pattern: `what (?:is|are|was)(?: all)?(?: (?:happening|going(?: on)?|planned|scheduled|coming up|(?:on|in) (?:my|the) (?:calendar|schedule|agenda|plate|planner)|on|left|(?:the|my) (?:plans?|schedule|agenda)))+${ABOUT}` },
  { kind: 'agenda', pattern: `(?:what|how) (?:is|are|does|do) my (?:schedule|agenda|calendar|plans?)(?: (?:look|looks|looking)(?: like)?)?` },
  { kind: 'agenda', needs: ['day'], pattern: '(?:what|how) (?:is|was|does|do)(?: my)?(?: up)?(?: (?:look|looks|looking)(?: like)?)?' },
  { kind: 'agenda', pattern: `(?:${HAVE}|(?:am|are) (?:i|we) doing|is) (?:anything|something|stuff|things|much|plans|(?:any|an?)(?: other)? (?:plans?|events?|meetings?|appointments?|things?|stuff))${TO_DO}${ABOUT}` },
  { kind: 'agenda', pattern: `what (?:events?|meetings?|appointments?|plans) (?:${HAVE}|i have)` },
  { kind: 'agenda', needs: ['day'], pattern: `(?:anything|any (?:other )?(?:plans|events?|meetings?|appointments?))${TO_DO}(?: i (?:have|need) to do)?${ABOUT}` },
  { kind: 'agenda', needs: ['day'], pattern: '(?:my (?:schedule|agenda|calendar)|schedule(?: for)?|(?:what|how) about)' },
  { kind: 'due', needs: ['day', 'mark'], pattern: `(?:got )?${WORK}(?: due)?` },
  { kind: 'agenda', needs: ['day', 'mark'], pattern: '(?:(?:got )?(?:events?|meetings?|appointments?|plans))?' },
  { kind: 'agenda', pattern: 'do (?:i|we) (?:need|have) to be (?:anywhere|somewhere)' },
  { kind: 'free', pattern: `(?:when |what time |how )?(?:am|are|was|were) (?:i|we) (?:still |all |totally |completely )?(?:free|busy|available|open|booked)(?: at all)?(?: (?:for|to|with)(?: (?!(?:if|and|or|then|before|after|until|till|unless|at|hours?|minutes?|mins?)\\b)[a-z]+){1,4})?` },
  { kind: 'free', pattern: '(?:how (?:free|busy) (?:am i|are we|is)|(?:when|what time) can i be free|do i have (?:any )?(?:free )?time|(?:is|are) (?:free|open|clear))' },
  { kind: 'free', needs: ['day', 'mark'], pattern: '(?:free|busy|available)' },
];
const COMPILED = RULES.map((rule) => ({ ...rule, re: new RegExp(`^(?:${rule.pattern})$`) }));

const NEXT = /^(?:what|when|where|what time) (?:is|are|do i have|do i have to be|am i going|am i doing)(?: coming| up)?(?: my| the| our)? next(?: up)?(?: (?<thing>.+?))?(?: (?:on|in) my (?:calendar|schedule|agenda))?(?: due)?$/;
const NEXT_LAST = /^(?:what|when|where) (?:do i have|is) (?<thing>.+?)(?: coming)?(?: up)? next$/;
const ANY_NEXT = /^(?:thing|one|up)?$/;

const WHERE = /^(?:where|what room|what building|which room|which building)$/;
const ASKED = new RegExp(`^(when|where|what time|what day|what date|which day|how soon|(?:what|which) (?:room|building)|how long (?:until|till|til)|how many (?:more )?(?:hours|days|weeks) (?:until|till|til)) (?:${IS} )?(?:i have )?(?!(?:am|should|can|could|will|do) i\\b)(.+)$`);
const WHETHER = new RegExp(`^(?:${HAVE}(?: to (?:be at|go to))?|is|are|was|does|has) (?!(?:any|some)thing\\b)(.+)$`);
const STATE = / (?:still|been|meet|meets|start|starts|begin|begins|end|ends|happen|happening|due|canceled|done|finished|held|scheduled|planned|is|are|on|off|at|in|over)$/;
const ARTICLE = /^(?:my|the|our|a|an|any|i have|i)\b ?/;

function bare(text: string): string {
  let said = text;
  while (ARTICLE.test(said)) said = said.replace(ARTICLE, '');
  while (STATE.test(said)) said = said.replace(STATE, '');
  return said.trim();
}

const notFound = (about: string) => new HttpError(422, `Couldn’t find ${clip(about, 36)} on your calendar.`, 'not_found');

function about(text: string | undefined, snap: Snapshot): About {
  const name = bare(text ?? '');
  if (!text) return { about: '', subjects: null };
  const subjects = findSubjects(name, snap);
  if (!subjects.length) throw notFound(name || text);
  return { about: name, subjects };
}

function read(text: string, snap: Snapshot): Query | null {
  const { said, isAsked } = readPlainly(normalizeWords(text));
  const past = /\b(?:did|was|were|had|yesterday|last (?:week|month|(?:sun|mon|tue|wed|thu|fri|sat)[a-z]*))\b/.test(said);
  const { time, rest: left } = readTime(said, { ...snap, past });
  const rest = left.replace(/ (?:(?<!going )on|for|at|(?<!turn |hand )in|from|of|the|this)$/, '');

  const next = rest.match(NEXT) ?? rest.match(NEXT_LAST);
  if (next && !time) {
    const thing = next.groups?.thing ?? '';
    const isKind = ANY_NEXT.test(thing) || new RegExp(`^(?:${CLASSES}|event|meeting|appointment|${WORK})$`).test(thing);
    return { kind: 'next', thing: ANY_NEXT.test(thing) ? '' : thing, isWhere: rest.startsWith('where'), ...(isKind ? about(undefined, snap) : about(thing, snap)) };
  }
  for (const { re, kind, needs = [] } of COMPILED) {
    const groups = rest.match(re);
    if (!groups || (needs.includes('day') && !time) || (needs.includes('mark') && !isAsked)) continue;
    const { work = '', about: topic, edge } = groups.groups ?? {};
    if (kind === 'free') return { kind, time, past };
    if (kind === 'due') return time?.hours?.isMoment ? null : { kind, time, work, past, ...about(topic, snap) };
    if (kind === 'classes' && !time && !edge && /^(?:when|what time|where)/.test(rest)) return { kind: 'next', thing: 'class', isWhere: rest.startsWith('where'), ...about(undefined, snap) };
    return { kind: 'agenda', time, classesOnly: kind === 'classes', edge: edge === 'first' || edge === 'last' ? edge : null, past, ...about(topic, snap) };
  }
  const asked = rest.match(ASKED);
  if (asked) return { kind: 'when', time, asks: WHERE.test(asked[1]) ? 'where' : 'when', past, ...about(asked[2], snap) };
  if (isAsked && time) {
    const subjects = findSubjects(rest, snap);
    if (subjects[0]?.type === 'class') return { kind: 'when', time, asks: 'whether', past, about: rest, subjects };
  }
  const whether = rest.match(WHETHER);
  if (!whether || (!time && !STATE.test(rest) && !rest.startsWith('do '))) return null;
  return { kind: 'when', time, asks: rest.endsWith(' canceled') ? 'canceled' : 'whether', past, ...about(whether[1], snap) };
}

export function readQuestion(text: string, snap: Snapshot): Query | HttpError | null {
  try {
    return read(text, snap);
  } catch (e) {
    if (e instanceof HttpError) return e;
    throw e;
  }
}
