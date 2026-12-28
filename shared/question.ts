import { startsWithAdd } from './quick-add.js';

export type Question =
  | { kind: 'agenda'; when: string; about: string; classesOnly: boolean; past: boolean }
  | { kind: 'due'; when: string; about: string; work: string; past: boolean }
  | { kind: 'next'; thing: string }
  | { kind: 'free'; when: string }
  | { kind: 'when'; when: string; about: string; asks: 'when' | 'where' | 'whether'; isCertain: boolean; past: boolean }
  | { kind: 'other' };

const NUMBER = '(?:\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)';
const CLOCK = '(?:\\d{1,2}(?::\\d\\d)? ?(?:am|pm|[ap])|\\d{1,2}:\\d\\d|noon|midday|midnight)';
const TIME = `(?:${CLOCK}|${NUMBER}(?: ?o ?clock)?)`;
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const ORDINAL = '\\d{1,2}(?:st|nd|rd|th)';
const WEEKDAY = '(?:sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:s|nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)';
const TOMORROW = '(?:tomm?orr?ow|tmrw|tmr|tmw|tmrow|tomoro|2moro|2morrow|2mrw)';
const DATE = `(?:${MONTH} (?:the )?(?:${ORDINAL}|\\d{1,2})(?: \\d{4})?|(?:the )?${ORDINAL}(?: (?:of )?${MONTH})?|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?)`;
const PART = '(?:morning|afternoon|evening|night)';
const DAY = `(?:(?:(?:the|this|next|nxt|last|coming|all|whole|entire) )*(?:today|2day|tdy|tonight|tonite|2nite|tn|${TOMORROW}|yesterday|${WEEKDAY}|weekend|wknd|week|wk|month)|${DATE})`;
const JOIN = '(?:(?:on|for|at|of|in|by|during|over|and|or|to|through|thru|till|until|from|-|–|&|the|this|next|week|later) )*';
const PIECES = [
  `between ${TIME} (?:and|to|-|–|&) ?${TIME}`,
  `(?:from )?${TIME} ?(?:to|-|–|until|till|til) ?${TIME}`,
  `(?:at|@|around|about|after|past|before|by|until|till|from|since|like) ${TIME}`,
  '(?:the )?rest of (?:the |this )?(?:day|week|month|today)',
  `(?:in |over )?(?:the )?next (?:couple (?:of )?|few |${NUMBER} )days`,
  `(?:in the |this |at |during the |the )${PART}`,
  DAY, CLOCK, PART, '(?:right )?now', 'later(?: on)?',
];
const PIECE = new RegExp(`^${JOIN}(?:${PIECES.join('|')})(?= |$)`);
const STARTS_A_DAY = new RegExp(`^${JOIN}(?:${PIECES.slice(0, 7).join('|')}|${CLOCK}|right now|later)(?= |$)`);

function isWhen(text: string): boolean {
  let rest = text;
  while (rest) {
    const piece = rest.match(PIECE)?.[0];
    if (!piece) return false;
    rest = rest.slice(piece.length).trim();
  }
  return true;
}

function splitWhen(text: string): { about: string; when: string } {
  const words = text.split(' ').filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const when = words.slice(i).join(' ');
    if (STARTS_A_DAY.test(when) && isWhen(when)) return { about: words.slice(0, i).join(' '), when };
  }
  for (let i = words.length; i > 0; i--) {
    const when = words.slice(0, i).join(' ');
    if (STARTS_A_DAY.test(when) && isWhen(when)) return { about: words.slice(i).join(' '), when };
  }
  return { about: words.join(' '), when: '' };
}

const TOPIC = /^(?:for|in|with|from|at|about) (?=\S)/;

function readTail(tail: string): { about: string; when: string } | null {
  if (isWhen(tail)) return { about: '', when: tail };
  const words = tail.split(' ');
  for (let i = 0; i < words.length; i++) {
    const before = words.slice(0, i).join(' ');
    const rest = words.slice(i).join(' ');
    if (!isWhen(before) || !TOPIC.test(rest)) continue;
    const { about, when } = splitWhen(rest.replace(TOPIC, ''));
    if (about) return { about: bare(about), when: `${before} ${when}`.trim() };
  }
  return null;
}

const EXPANSIONS: [RegExp, string][] = [
  [/['’`]/g, ''],
  [/\b(?:wat|wut|wht)\b/g, 'what'], [/\bwats\b/g, 'what is'],
  [/\bwhat ?re\b/g, 'what are'],
  [/\b(what|when|where|who|how|that|there)s\b/g, '$1 is'],
  [/\bim\b/g, 'i am'], [/\bive\b/g, 'i have'], [/\bwere\b(?= (?:free|busy))/g, 'we are'],
  [/\b(?:doi|d i)\b/g, 'do i'], [/\bu\b/g, 'you'], [/\bplz\b/g, 'pls'], [/\bgotta\b/g, 'have to'],
  [/\b(?:cancelled|canceld|cancled)\b/g, 'canceled'],
];
const OPENERS = /^(?:(?:hey|hi|hello|yo|ok|okay|so|um+|uh+|wait|and|also|oh|lol|penciled|please|pls|quick question|question|actually|bro|like|just)\b[\s,:-]*)+/;
const CLOSERS = /[\s,]+(?:please|pls|lol|lmao|again|thanks|thx|ty|then|exactly|tho|though|rn|bro|btw|for real|anyway)$/;
const ASKS_TO_BE_TOLD = /^(?:(?:can|could|will|would) you (?:please |pls )?)?(?:tell|show|give|remind) me (?:about )?(?=(?:what|when|where|if|whether|how|which|my (?:schedule|agenda|calendar|day|week))\b)|^(?:do you know|i want to know|i wonder|wondering|check) (?=(?:what|when|where|if|whether|how)\b)/;
const IF_I = /^(?:if|whether) i (am|have)\b/;

function plainly(text: string): string {
  let said = text.toLowerCase().replace(/\p{Extended_Pictographic}|\uFE0F/gu, ' ').replace(/[?!.…]+(?=\s|$)/g, ' ').replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
  for (const [from, to] of EXPANSIONS) said = said.replace(from, to);
  said = said.replace(OPENERS, '');
  while (CLOSERS.test(said)) said = said.replace(CLOSERS, '');
  return said.replace(ASKS_TO_BE_TOLD, '').replace(IF_I, (_, verb: string) => (verb === 'am' ? 'am i' : 'do i have')).trim();
}

const WORK = '(?:home ?works?|hws?|hmwk|hwk|assignments?|(?:school ?|course ?)?work|exams?|midterms?|finals?|tests?|quiz(?:zes)?|projects?|essays?|papers?|psets?|problem sets?|lab reports?|deadlines?)';
const CLASSES = '(?:class|classes|clases|school|lectures?)';
const DO_I_HAVE = '(?:(?:do|did|will|would) (?:i|we) (?:still |even |actually |already )?(?:have|got|get)(?: got)?|have i got)';
const IS_THERE = `(?:${DO_I_HAVE}|is there|are there|(?:got|have)(?= any))`;
const STUFF = '(?: (?:else|going on|planned|scheduled|coming up|happening|left|up|on (?:my|the) (?:calendar|schedule|agenda|plate|planner|plan)|on|to do|to be at))*';
const MY_TIME = '(?:(?<period>week|weekend|month)|day|schedule|agenda|calendar|plans?)';

type Read = (match: RegExpMatchArray, tail: { about: string; when: string }, said: string) => Question | null;
const past = (text: string) => /\b(?:did|was|were|had|yesterday|last)\b/.test(text);
const agenda = (classesOnly: boolean): Read => (_, tail, said) => ({ kind: 'agenda', ...tail, classesOnly, past: past(said) });
const due: Read = (m, tail, said) => ({ kind: 'due', ...tail, work: m.groups?.work ?? '', past: past(said) });
const needsDay = (read: Read): Read => (m, tail, said) => (tail.when ? read(m, tail, said) : null);

const RULES: [string, Read][] = [
  [`(?:what|which)(?: all| else| other)?(?: (?<work>${WORK}))? (?:is|are|was|were)(?: (?:still|all|everything))?(?: (?:do|due))`, due],
  [`(?:what|which|how much|how many)(?: other| kind of)? (?<work>${WORK}) (?:${DO_I_HAVE}|i have|is there|are there|is|are)(?: to (?:do|finish|turn in|submit|hand in))?(?: left| coming up)?(?: due)?`, due],
  [`what(?: else| all)? (?:do i have|i have|do i need|i need)(?: that is)?(?: due| to (?:turn in|submit|hand in|finish))`, due],
  [`(?:${IS_THERE}|is|are|any)(?: any| anything| some| much| an?)? (?<work>${WORK})(?: to (?:do|finish|turn in))?(?: coming up)?(?: due)?(?: coming up)?`, due],
  [`(?:${IS_THERE} |is )?(?:anything|something|stuff)(?: else)?(?: that is)?(?: is)?(?: due| to (?:turn in|submit|hand in))`, due],
  [`(?:${IS_THERE}(?: any| a)?|what|which|how many|any)(?: of my)? ${CLASSES}(?: (?:${DO_I_HAVE}|i have|are there|is there|are on))?`, (m, tail, said) => (/^(?:what|which|how many) \w+$/.test(m[0]) && !tail.when ? null : agenda(true)(m, tail, said))],
  [`what (?:are|is) my(?: first| last)? ${CLASSES}`, agenda(true)],
  [`(?:when|what time|where) (?:is|are|do i have|does)(?: my)?(?: first| last)? ${CLASSES}(?: start| end| next)?`, (m, tail, said) => (tail.when ? agenda(true)(m, tail, said) : { kind: 'next', thing: 'class' })],
  [`what(?: all| else)? (?:${DO_I_HAVE}|i have|i am doing|(?:am|are) (?:i|we) (?:doing|up to))${STUFF}`, agenda(false)],
  [`what (?:is|are|was)(?: all)?(?: (?:happening|going on|planned|scheduled|coming up|(?:on|in) (?:my|the) (?:calendar|schedule|agenda|plate|planner)|on|left|there|(?:the|my) (?:plans?|schedule|agenda|move)))+(?: for me)?`, agenda(false)],
  [`(?:what|how) (?:is|are|does|do) (?:my|the) ${MY_TIME}(?: (?:look|looks|looking)(?: like)?)?`, (m, tail, said) => agenda(false)(m, { ...tail, when: tail.when || (m.groups?.period ? `this ${m.groups.period}` : '') }, said)],
  [`what (?:is|was)(?: up)?`, needsDay(agenda(false))],
  [`(?:how|what) (?:is|does|do)(?: my)?`, (m, tail, said) => (/ look/.test(said) ? needsDay(agenda(false))(m, tail, said) : null)],
  [`(?:${IS_THERE}|(?:am|are) (?:i|we) doing) (?:anything|something|stuff|things|much|any(?: other)? (?:plans|events|meetings|appointments|things|stuff)|plans)${STUFF}`, agenda(false)],
  [`anything${STUFF}`, (m, tail, said) => (m[0] !== 'anything' || tail.when ? agenda(false)(m, tail, said) : null)],
  [`my (?:schedule|agenda|calendar)`, needsDay(agenda(false))],
  [`schedule for`, needsDay(agenda(false))],
  [`(?:when |what time |how )?(?:am|are) (?:i|we) (?:still |all |totally |completely )?(?:free|busy|available|open|booked)(?: at all)?(?: (?:for|to|with) (?:(?!(?:on|at|tomorrow|today|tonight|next|this)\\b)\\S+ )*?\\S+?)??`, (_, tail) => ({ kind: 'free', when: tail.when })],
  [`(?:when|what time) (?:will|can) i be free`, (_, tail) => ({ kind: 'free', when: tail.when })],
  [`do i have (?:any )?(?:free )?time`, (_, tail) => ({ kind: 'free', when: tail.when })],
];
const COMPILED = RULES.map(([source, read]) => [new RegExp(`^${source}(?= |$)`), read] as const);

const THING = `(?:thing|one|event|meeting|appointment|class|lecture|${WORK})`;
const NEXT = [
  new RegExp(`^(?:what|when|where|what time) (?:is|are) (?:coming |up )?(?:my |the |our )?next(?: up)?(?: (${THING}))?(?: (?:on|in|for) (?:my |the )?(?:calendar|schedule|agenda|me|today))?(?: due| start)?$`),
  new RegExp(`^(?:what|when|where|what time) (?:do i have|do i have to be|am i going|am i doing|is) (?:my |the )?next(?: (${THING}))?$`),
  /^what do i have (?:up|coming up) next$/,
];

const ARTICLES = /^(?:(?:my|the|our|your|a|an|any|this|that|it|i|we|have|got|need|to be at|to go to|go to|get to|again|do|does|supposed to)\b ?)+/;
const VERBS = / (?:meet|meets|start|starts|starting|begin|begins|end|ends|happen|happens|happening|due|again|at|on|in|held|over|located|class time|scheduled|scheduled for|planned)$/;
const bare = (text: string) => {
  let said = text.replace(ARTICLES, '');
  while (VERBS.test(said)) said = said.replace(VERBS, '');
  return said.trim();
};
const PLAINLY_ASKS = /^(?:my|the|our|i|we)\b|\b(?:meets?|starts?|begins?|ends?|due)\b/;
const ANOTHER_REQUEST = /\b(?:and|then|also)\b.*\b(?:add|put|cancel|move|push|schedule|delete|remove|mark|remind)\b/;
const NOBODY = /^(?:it|that|this|there|he|she|they|you|everyone|everything|someone|who|what)?$/;

const WHEN_IS = /^(when|where|what time|what day|what date|which day|how soon|what room|what building|which room|which building|how long (?:until|till|til)|how many (?:more )?(?:hours|days|weeks) (?:until|till|til)) (?:(is|are|was|were|does|do|did|will|am) )?(.+)$/;
const HAVE_X = new RegExp(`^(?:do i (?:still |even |actually )?have|have i got|is there|are there) (?:to go to |to be at )?(?!to\\b)(.+)$`);
const IS_X = /^(?:is|are) (.+?) (?:still )?(?:canceled|cancelled|on|happening|off|due|done|finished|meeting)(?: (.+))?$/;
const IS_X_THEN = /^(?:is|are) (.+)$/;

type Context = { hasMark: boolean; namesClock: boolean; isName: boolean; past: boolean };

function readWhen(said: string, { hasMark, namesClock, isName, past }: Context): Question | null {
  const asked = said.match(WHEN_IS);
  if (asked) {
    const [, word, verb, rest] = asked;
    const isAboutMine = PLAINLY_ASKS.test(rest);
    if (!verb && !/^how long|^how many/.test(word) && !/^(?:my|the)\b.+ (?:is|are|starts?|ends?|meets?|due)\b/.test(rest)) return null;
    if (!hasMark && (isName || (namesClock && !/\bmy\b/.test(rest)))) return null;
    const { about, when } = splitWhen(rest.replace(/ (?:is|are)$/, '').replace(/ (?:is|are)(?= (?:on|at|due)$)/, ''));
    const thing = bare(about);
    if (NOBODY.test(thing)) return null;
    if (ANOTHER_REQUEST.test(rest)) return { kind: 'other' };
    return { kind: 'when', about: thing, when, asks: /^where|room|building/.test(word) ? 'where' : 'when', isCertain: word !== 'where' || hasMark || isAboutMine || verb === 'does' || verb === 'do', past: past || verb === 'was' || verb === 'did' };
  }
  const have = said.match(HAVE_X);
  const is = have ? null : said.match(IS_X) ?? (hasMark ? said.match(IS_X_THEN) : null);
  const rest = have?.[1] ?? (is ? `${is[1]} ${is[2] ?? ''}`.trim() : '');
  if (!rest || (is && !hasMark && isName)) return null;
  if (ANOTHER_REQUEST.test(rest)) return { kind: 'other' };
  const { about, when } = splitWhen(rest);
  const thing = bare(about);
  if (is && !hasMark && !when && !/^(?:my|the)\b/.test(rest)) return null;
  if (NOBODY.test(thing) || (is && IS_X_THEN.test(said) && !IS_X.test(said) && !when) || (is && /^(?:this|that|we|i|you|they|it|there)\b/.test(is[1]))) return null;
  return { kind: 'when', about: thing, when, asks: 'whether', isCertain: true, past };
}

const SUGGESTS = /^(?:(?:how|what) about|what if|why not|why dont|how to|(?:can|could|will|would|should|shall) (?:you|we)|do you|did you)\b/;
const ASKING_WORD = /^(?:what|when|where|who|whose|which|why|how|do|does|did|am|is|are|was|were|will|would|should|can i|could i|have i|has|any(?:thing|one|body)?)\b/;
const ABOUT_ME = /^(?:(?:what|when|where|which|how (?:many|much|long|often|late|early)|who)(?: \S+){0,3} (?:do|did|should|will|can|am|have) i\b|(?:do|did|should|have) i\b)/;

const ASKS_OPENLY = /^(?:what (?:is|are|was) (?:the|my|a)\b|what (?:day|time|date) is it\b|how (?:is|are|was) (?:the|my)\b|how (?:many|much|long)\b|why (?:is|are|do|does|did)\b)/;

const NAMED = /\s(?:Is|Are|Am|Do|Does|Did|Have|Has|The|My|Up|It|Was|To|A|An|On|This|That|Your|You|We|Met|Next|Love|Not|Be)\b/;
const isTitled = (text: string) => NAMED.test(text) && /\p{Ll}/u.test(text);

const LONGEST_QUESTION = 300;

export function readQuestion(text: string): Question | null {
  const typed = text.trim();
  if (typed.length > LONGEST_QUESTION) return null;
  if (startsWithAdd(typed) && !/^schedule for\b/i.test(typed)) return null;
  const said = plainly(typed);
  const hasMark = /\?[\s?!.\p{Extended_Pictographic}]*$/u.test(typed);
  const next = NEXT.map((re) => said.match(re)).find(Boolean);
  if (next) return { kind: 'next', thing: next[1] ?? '' };

  const withoutLook = said.replace(/ look(?:s|ing)?(?: like)?$/, '');
  for (const sentence of new Set([said, withoutLook])) {
    for (const [pattern, read] of COMPILED) {
      const match = sentence.match(pattern);
      const tail = match && readTail(sentence.slice(match[0].length).trim());
      const question = tail && read(match, tail, said);
      if (question) return question;
    }
  }
  const freeDay = said.match(/^(?:is|are) (.+) (?:free|open|clear)$/);
  if (freeDay && isWhen(freeDay[1])) return { kind: 'free', when: freeDay[1] };
  const freeThen = hasMark ? said.match(/^(?:free|busy|available) (.+)$/) : null;
  if (freeThen && isWhen(freeThen[1])) return { kind: 'free', when: freeThen[1] };

  const isName = isTitled(typed);
  const namesClock = new RegExp(`\\b${CLOCK}(?= |$)`).test(said);
  const when = readWhen(said, { hasMark, isName, namesClock, past: past(said) });
  if (when) return when;
  if (isName || SUGGESTS.test(said)) return null;
  if ((hasMark && ASKING_WORD.test(said)) || ABOUT_ME.test(said) || (ASKS_OPENLY.test(said) && !namesClock)) return { kind: 'other' };
  return null;
}

export function isQuestion(text: string): boolean {
  const question = readQuestion(text);
  return !!question && (question.kind !== 'when' || question.isCertain);
}
