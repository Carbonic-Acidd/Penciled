export const PAGES = {
  letters: ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'],
  numbers: ['1234567890', '-/:;()$&@"', ".,?!'#"],
  more: ['[]{}#%^*+=', '_\\|~<>€£¥•', ".,?!'`"],
} as const;

export type Page = keyof typeof PAGES;
