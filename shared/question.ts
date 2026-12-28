import { startsWithAdd } from './quick-add.js';

const EXPANSIONS: [RegExp, string][] = [
  [/['’`]/g, ''],
  [/\b(?:wat|wut|wht)(s?)\b/g, 'what$1'], [/\bwhat ?re\b/g, 'what are'],
  [/\b(what|when|where|who|how|that|there)s\b/g, '$1 is'],
  [/\bim\b/g, 'i am'], [/\b(?:will|would) i be (?=free|busy|available|open|booked)/g, 'am i '], [/\bive\b/g, 'i have'], [/\bwere (?=free|busy)/g, 'we are '],
  [/\bdoi\b/g, 'do i'], [/\bplz\b/g, 'pls'], [/\bgotta\b/g, 'have to'], [/\b(do|did) (i|we) (?:have got|got|get)\b/g, '$1 $2 have'], [/\b(?:have|had) i got\b/g, 'do i have'],
  [/^(?:got|have) (?=any)/, 'do i have '], [/\b(?:cancelled|canceld|cancled)\b/g, 'canceled'],
];
const OPENERS = /^(?:(?:hey|hi|hello|yo|ok|okay|so|um+|uh+|wait|and|also|oh|lol|penciled|please|pls|quick question|question|actually|bro|like|just)\b[\s,:-]*)+/;
const CLOSERS = /\s+(?:please|pls|lol|lmao|again|thanks|thx|ty|then|exactly|tho|though|rn|bro|btw|for real|anyway)$/;
const TOLD = /^(?:(?:can|could|will|would) (?:you|u) (?:please |pls )?)?(?:(?:tell|show|give|read) me (?:about )?|(?:list|show|check) (?=my\b)|remind me (?=what (?:is|do|am|i have)\b|when .+ (?:is|are|starts?|due)$)|(?:do you know|i want to know|i wonder|wondering) (?=(?:what|when|where|if|whether|how)\b))/;

export function readPlainly(text: string): { said: string; isAsked: boolean } {
  let said = text.toLowerCase().replace(/\p{Extended_Pictographic}|\uFE0F/gu, ' ').replace(/[?!.…]+(?=\s|$)|,/g, ' ').replace(/\s+/g, ' ').trim();
  const hasMark = /\?[\s?!.\p{Extended_Pictographic}\uFE0F]*$/u.test(text);
  said = said.replace(OPENERS, '');
  for (const [from, to] of EXPANSIONS) said = said.replace(from, to);
  while (CLOSERS.test(said)) said = said.replace(CLOSERS, '');
  const told = said.replace(TOLD, '').replace(/^(?:if|whether) i (am|have)\b/, (_, verb: string) => (verb === 'am' ? 'am i' : 'do i have'));
  return { said: told, isAsked: hasMark || told !== said };
}

const DAY = '(?:(?:on|this|next) )*(?:today|tonight|tomorrow|tmrw|tmr|week|weekend|month|(?:sun|mon|tue|wed|thu|fri|sat)[a-z]*|\\d)';
const HAPPENING = new RegExp(`\\b(?:concert|party|show|play|movie|film|screening|talk|panel|workshop|rally|gig|seminar|lecture|rehearsal|contest|rave|karaoke|trivia|taping|filming|drive|mic|exhibit|club|gala|festival|conference|webinar|performance)(?= ${DAY}|$)`);
const CLOCK = /\b\d{1,2}(?::\d\d)? ?(?:am|pm|[ap])\b|\b\d{1,2}:\d\d\b|\bat (?:\d|noon|midnight)|\b\d{1,2}\s?(?:-|–|to)\s?\d|\bnoon\b/;
const TITLED = /\s(?:Is|Are|Am|Do|Does|Did|Have|Has|The|My|Up|It|Was|To|A|An|On|This|That|Your|You|We|Met|Next|Love|Not|Be)\b/;

const SURE = new RegExp(`^(?:${[
  '(?:do|did|will) (?:i|we) (?:still |even |actually |already )?have(?! what\\b)', 'do (?:i|we) need', 'is there', 'are there', 'what (?:else |all )?(?:do|did) (?:i|we) have(?! to\\b)',
  '(?:when |what time |how )?(?:am|are|was|were) (?:i|we) (?:still |all |totally |completely )?(?:free|busy|available|open|booked)', 'how (?:free|busy) (?:am|are)',
  '(?:what|which|any|anything|is any|is anything) (?:.+ )?(?:is |are )?due',
].join('|')})\\b`);
const THING = '(?:class(?:es)?|lectures?|exams?|midterms?|finals?|tests?|quiz(?:zes)?|homework|hws?|assignments?|projects?|essays?|papers?|psets?|events?|meetings?|appointments?|plans)';
const ANY_THING = new RegExp(`^any (?:other )?${THING}\\b`);
const BARE = new RegExp(`^(?:anything(?: (?:i (?:need|have) to do|(?:for|in) \\S+))?|what time(?: my)?(?: \\S+){1,2}|my (?:schedule|agenda|calendar|classes)|schedule for|(?:what|how) about)(?: for)? ${DAY}(?: \\S+)?$`);
const BARE_ASKED = new RegExp(`^(?:(?:free|busy|available) ${DAY}.*|(?:(?:got )?${THING}(?: due)? )?${DAY}(?: (?:morning|afternoon|evening|night))?)$`);
const REQUESTS = /^(?:(?:how|what) about|what if|why (?:not|dont)|how to|(?:can|could|will|would|should|shall|did|do) (?:you|u)|(?:can|could|will|would|should|shall) we|can i (?:add|put|get|move|push|schedule)|(?:what|who|when|where) (?:a|the|we)\b)\b/;
const WORD = '(?:what|which|when|where|who|whose|why|how)';
const ASKS = new RegExp(`^(?:(?:when|where|(?:what|which|who|whose|why|how)(?: \\S+){0,2}) (?:is|are|am|was|were|do|does|did|will|have|should|can)|(?:am|should|can|will|did|do|have) i|do we|(?:is|are|does|has)(?! (?:this|that|it|we|you)\\b)|how (?:long|many \\S+) (?:until|till?)|(?:was|were) (?:i|we|my|the|there|\\S+ (?:canceled|on)))\\b`);
const ANY = new RegExp(`^(?:${WORD}|do|does|did|am|is|are|was|were|will|would|should|can i|could i|have i|has|any(?:thing|one|body)?)\\b`);
const IS_MINE = /^(?:which|what) class(?:es)? (?:is|are)\b|^(?:when|where|what time) (?:do|am) i\b|^(?:is|are|does)\b|^(?:when|where|what time|what do i|what am i|do i have|have i)\b(?: is| are| does)?(?: my\b| to\b|$)|^(?:what|do) (?:do )?i have\b/;
const OPEN_ENDED = /^(?:(?:what|who|whose) (?!time)|why |how )/;

const LONGEST = 300;

export function isQuestion(text: string): boolean {
  if (text.length > LONGEST) return false;
  const { said, isAsked } = readPlainly(text);
  if (BARE.test(said)) return true;
  if (startsWithAdd(text)) return false;
  if (SURE.test(said) || (ANY_THING.test(said) && !/\?\s+\w/.test(text)) || (isAsked && BARE_ASKED.test(said))) return true;
  const isTitle = TITLED.test(text) && /\p{Ll}/u.test(text);
  if (isTitle || REQUESTS.test(said)) return false;
  const namesClock = CLOCK.test(said);
  if (HAPPENING.test(said) && (OPEN_ENDED.test(said) || (namesClock && !isAsked))) return false;
  if (isAsked) return ANY.test(said);
  return ASKS.test(said) && (!namesClock || IS_MINE.test(said));
}
