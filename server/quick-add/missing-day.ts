const MONTH = '(?<month>jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DAY = '(?<day>29|3\\d)(?:st|nd|rd|th)?\\b';
const DAY_FIRST = '(?<day>29|3[01])(?:st|nd|rd|th)?\\b';
const YEAR = '(?:,?\\s+(?<year>20\\d\\d)\\b)?';
const RANGE_START = '(?:\\d{1,2}(?:st|nd|rd|th)?\\s*(?:-|–|to|through|thru)\\s*)?';
const NOT_A_LENGTH = '(?!\\s*-?\\s*(?:mins?|minutes?|h|hrs?|hours?|days?)\\b|[:%])';
const NOT_ANOTHER_DAY = '(?!\\s+\\d{1,2}(?!\\d|\\s*(?::|[ap]m?\\b)))';
const SPELLED_DATES = [
  `\\b${MONTH}\\.?\\s+(?:the\\s+)?${RANGE_START}${DAY}${YEAR}${NOT_A_LENGTH}`,
  `(?<![\\d:/.-])${DAY_FIRST}\\s+(?:of\\s+)?${MONTH}\\b\\.?${YEAR}${NOT_ANOTHER_DAY}`,
  '\\b(?<year>20\\d\\d)-(?<month>0[1-9]|1[0-2])-(?<day>29|3[01])\\b',
].map((source) => new RegExp(source, 'gi'));
const SLASH_DATE = /(?<![\d/])(?<month>0?[1-9]|1[0-2])\/(?<day>29|3[01])(?:\/(?<year>(?:20)?\d\d))?(?![\d/])/g;
const DUE_SLASH_DATE = new RegExp(`(?<=\\b(?:due|on|by)\\s+)${SLASH_DATE.source}`, 'gi');
const DATES = { everywhere: [...SPELLED_DATES, SLASH_DATE], 'after due': [...SPELLED_DATES, DUE_SLASH_DATE], nowhere: SPELLED_DATES };

const monthNumber = (said: string) => Number(said) || new Date(`${said.slice(0, 3)} 1 2000`).getMonth() + 1;
const monthName = (month: number) => new Date(Date.UTC(2000, month - 1)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long' });

type Context = { today: string; past: boolean; slashDates: keyof typeof DATES; alreadyRead: (from: number, to: number) => boolean };

export function missingDay(text: string, { today, past, slashDates, alreadyRead }: Context): string | null {
  const thisYear = Number(today.slice(0, 4));
  const comingYear = today.slice(5) <= '02-29' ? thisYear : thisYear + 1;
  for (const { index, 0: phrase, groups } of DATES[slashDates].flatMap((date) => [...text.matchAll(date)])) {
    if (!groups || alreadyRead(index, index + phrase.length)) continue;
    const month = monthNumber(groups.month);
    const day = Number(groups.day);
    const existsIn = (year: number) => day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
    const saidYear = groups.year ? Number(groups.year.padStart(4, '20')) : null;
    const years = saidYear ? [saidYear] : past ? [comingYear, thisYear, thisYear - 1] : [comingYear];
    if (years.some(existsIn)) continue;
    const isLeapDay = month === 2 && day === 29;
    return `${monthName(month)} ${day}${saidYear || isLeapDay ? ` in ${years[0]}` : ''}`;
  }
  return null;
}
